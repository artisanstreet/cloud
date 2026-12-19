import { Effect, Match, Schema, pipe } from "effect";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import * as C from "../../contracts/editor/settings.ts";
import { base64url_decode, base64url_encode, decrypt_with_key, encrypt_with_key } from "../../crypto.ts";
import { bad_request, internal, payload_too_large } from "../../errors.ts";
import { AppConfigTag, DbTag, db_run } from "../../services/deps.ts";
import type { MachinePrincipal } from "../../services/machines.ts";
import { check_budget } from "../../services/ratelimit.ts";
import { authorized } from "./machine.ts";
import advance from "../../db/queries/editor/settings/advance.sql";
import changes from "../../db/queries/editor/settings/changes.sql";
import head from "../../db/queries/editor/settings/head.sql";
import usage from "../../db/queries/editor/settings/usage.sql";
import write from "../../db/queries/editor/settings/write.sql";

const max_entries = 8192;
const max_bytes = 64 << 20;

type Pull = typeof C.Pull.Type;
type Push = typeof C.Push.Type;
const unavailable = () => internal("account settings unavailable");
const invalid = () => bad_request("invalid account setting");

const derive = (master: Uint8Array, account_id: string, purpose: "storage" | "client") =>
  hkdf(sha256, master, new TextEncoder().encode("artisan:editor:settings:v1:" + purpose), new TextEncoder().encode(account_id), 32);

export const unlock = (principal: MachinePrincipal) =>
  Effect.gen(function* () {
    const { master_key } = yield* AppConfigTag;
    const { account_id } = principal;
    return yield* authorized(principal, Effect.sync(() => ({
      account_id, key: base64url_encode(derive(master_key.raw, account_id, "client")),
    })));
  });

const storage = (account_id: string) =>
  Effect.gen(function* () {
    const { master_key } = yield* AppConfigTag;
    const key = derive(master_key.raw, account_id, "storage");
    const purpose = (name: string, revision: number) => JSON.stringify([account_id, name, revision]);
    return {
      seal: (name: string, revision: number, bytes: Uint8Array) =>
        Effect.try({ try: () => encrypt_with_key(key, bytes, purpose(name, revision)), catch: unavailable }),
      open: (name: string, revision: number, bytes: Uint8Array) =>
        Effect.try({ try: () => base64url_encode(decrypt_with_key(key, bytes, purpose(name, revision))), catch: unavailable }),
    };
  });

export const pull = (principal: MachinePrincipal, { after }: Pull) =>
  Effect.gen(function* () {
    const { account_id } = principal;
    const { open } = yield* storage(account_id);
    return yield* authorized(principal, Effect.gen(function* () {
      const { db } = yield* DbTag;
      const latest = yield* db_run(() => head.run(db, { account_id }));
      const rows = yield* db_run(() => changes.run(db, { account_id, after }));
      const entries = yield* Effect.forEach(rows, ({ key, revision, ciphertext }) =>
        Effect.map(
          ciphertext ? open(key, revision, new Uint8Array(ciphertext)) : Effect.succeed(null),
          (value) => ({ key, revision, value }),
        ));
      return yield* Schema.decodeUnknown(C.Changes)({ account_id, head: latest?.revision ?? 0, entries }).pipe(
        Effect.mapError(unavailable),
      );
    }));
  });

const decode = (encoded: string) =>
  pipe(
    Effect.try({ try: () => base64url_decode(encoded), catch: invalid }),
    Effect.filterOrFail((bytes) => bytes.length > 28 && base64url_encode(bytes) === encoded, invalid),
  );

export const push = (principal: MachinePrincipal, { entries }: Push) =>
  Effect.gen(function* () {
    const { account_id } = principal;
    const { now } = yield* AppConfigTag;
    yield* check_budget("editor:settings:" + account_id, 60, 120, now());
    if (new Set(entries.map(({ key }) => key)).size !== entries.length) return yield* Effect.fail(invalid());
    const { seal } = yield* storage(account_id);
    const decoded = yield* Effect.forEach(entries, ({ key, previous, value }) =>
      Effect.map(
        Match.value(value).pipe(Match.when(null, () => Effect.succeed(null)), Match.orElse(decode)),
        (bytes) => ({ key, previous, bytes }),
      ));
    return yield* authorized(principal, Effect.gen(function* () {
      const { db } = yield* DbTag;
      const { revision: last } = yield* db_run(() => advance.run(db, { account_id, count: decoded.length }));
      const results = yield* Effect.forEach(decoded, ({ key, previous, bytes }, index) =>
        Effect.gen(function* () {
          const revision = last - decoded.length + index + 1;
          const ciphertext = bytes ? yield* seal(key, revision, bytes) : null;
          const row = yield* db_run(() => write.run(db, { account_id, key, revision, previous, ciphertext }));
          return { key, revision: row?.revision ?? null };
        }));
      const held = yield* db_run(() => usage.run(db, { account_id }));
      if ((held.entries ?? 0) > max_entries || (held.bytes ?? 0) > max_bytes)
        return yield* Effect.fail(payload_too_large("account settings are full"));
      return { results };
    }));
  });
