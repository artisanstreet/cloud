import { Effect, Match, Schema, pipe } from "effect";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import * as C from "../../contracts/editor/credentials.ts";
import { base64url_decode, base64url_encode, decrypt_with_key, encrypt_with_key } from "../../crypto.ts";
import { bad_request, conflict, internal } from "../../errors.ts";
import { AppConfigTag, DbTag, db_run } from "../../services/deps.ts";
import type { MachinePrincipal } from "../../services/machines.ts";
import { check_budget } from "../../services/ratelimit.ts";
import { authorized } from "./machine.ts";
import entries from "../../db/queries/editor/credentials/list.sql";
import current from "../../db/queries/editor/credentials/read.sql";
import create from "../../db/queries/editor/credentials/create.sql";
import update from "../../db/queries/editor/credentials/update.sql";
import remove from "../../db/queries/editor/credentials/remove.sql";
import reserve from "../../db/queries/editor/credentials/renew.sql";

type Read = typeof C.Read.Type;
type Write = typeof C.Write.Type;
const changed = () => conflict("engine credential has changed");
const invalid = () => bad_request("invalid engine credential");
const unavailable = () => internal("engine credential unavailable");
const RENEWAL_MS = 120_000;

const slot = (account_id: string, { engine, seat }: Read | Write) => ({
  account_id, engine, seat,
});

const derive = (master: Uint8Array, account_id: string, purpose: "storage" | "client") =>
  hkdf(sha256, master, new TextEncoder().encode("artisan:editor:credentials:v1:" + purpose), new TextEncoder().encode(account_id), 32);

export const unlock = (principal: MachinePrincipal) =>
  Effect.gen(function* () {
    const { master_key } = yield* AppConfigTag;
    const { account_id } = principal;
    return yield* authorized(principal, Effect.sync(() => ({
      account_id, key: base64url_encode(derive(master_key.raw, account_id, "client")),
    })));
  });

const cipher = (account_id: string, { engine, seat, revision }: Read) =>
  Effect.gen(function* () {
    const { master_key } = yield* AppConfigTag;
    const key = derive(master_key.raw, account_id, "storage");
    const purpose = JSON.stringify([account_id, engine, seat, revision]);
    return {
      seal: (bytes: Uint8Array) => encrypt_with_key(key, bytes, purpose),
      open: (bytes: Uint8Array) => decrypt_with_key(key, bytes, purpose),
    };
  });

export const list = (principal: MachinePrincipal) =>
  authorized(principal, Effect.gen(function* () {
    const { db } = yield* DbTag;
    const { account_id } = principal;
    const rows = yield* db_run(() => entries.run(db, { account_id }));
    return yield* Schema.decodeUnknown(C.Catalog)({ account_id, entries: rows }).pipe(
      Effect.mapError(unavailable),
    );
  }));

export const read = (principal: MachinePrincipal, input: Read) =>
  Effect.gen(function* () {
    const { open } = yield* cipher(principal.account_id, input);
    return yield* authorized(principal, Effect.gen(function* () {
      const { db } = yield* DbTag;
      const params = { ...slot(principal.account_id, input), revision: input.revision };
      const row = yield* db_run(() => current.run(db, params));
      if (!row?.ciphertext) return yield* Effect.fail(changed());
      const credential = yield* Effect.try({
        try: () => base64url_encode(open(new Uint8Array(row.ciphertext))),
        catch: unavailable,
      });
      return { credential };
    }));
  });

const decode = (encoded: string) =>
  pipe(
    Effect.try({ try: () => base64url_decode(encoded), catch: invalid }),
    Effect.filterOrFail((bytes) => bytes.length > 28 && bytes.length <= 262144 && base64url_encode(bytes) === encoded, invalid),
  );

export const write = (principal: MachinePrincipal, input: Write) =>
  Effect.gen(function* () {
    const { engine, seat, previous, credential } = input;
    if (seat !== "primary" && engine !== "codex" && engine !== "claude")
      return yield* Effect.fail(invalid());
    const { now } = yield* AppConfigTag;
    yield* check_budget("editor:credentials:" + principal.account_id, 60, 60, now());
    const params = slot(principal.account_id, input);
    const { seal } = yield* cipher(principal.account_id, { engine, seat, revision: previous + 1 });
    const ciphertext = yield* Match.value(credential).pipe(
      Match.when(null, () => Effect.succeed(null)),
      Match.orElse((encoded) => decode(encoded).pipe(
        Effect.flatMap((bytes) => Effect.try({ try: () => seal(bytes), catch: unavailable })),
      )),
    );
    return yield* authorized(principal, Effect.gen(function* () {
      const { db } = yield* DbTag;
      const row = yield* Match.value(ciphertext).pipe(
        Match.when(null, () => db_run(() => remove.run(db, { ...params, previous }))),
        Match.orElse((bytes) => previous === 0
          ? db_run(() => create.run(db, { ...params, ciphertext: bytes }))
          : db_run(() => update.run(db, { ...params, previous, ciphertext: bytes }))),
      );
      if (!row) return yield* Effect.fail(changed());
      return { revision: row.revision };
    }));
  });

export const renew = (principal: MachinePrincipal, input: Read) =>
  Effect.gen(function* () {
    const { now } = yield* AppConfigTag;
    yield* check_budget("editor:credentials:renew:" + principal.account_id, 60, 60, now());
    const at = now();
    return yield* authorized(principal, Effect.gen(function* () {
      const { db } = yield* DbTag;
      const reserved = yield* db_run(() => reserve.run(db, {
        ...slot(principal.account_id, input),
        revision: input.revision,
        machine_id: principal.machine_id,
        now: new Date(at).toISOString(),
        until: new Date(at + RENEWAL_MS).toISOString(),
      }));
      return { granted: reserved.length > 0 };
    }));
  });
