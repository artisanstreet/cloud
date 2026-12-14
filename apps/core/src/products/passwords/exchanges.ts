import { Effect, Schema } from "effect";
import { digest, request_id } from "@artisanstreet/passwords/protocol";
import * as C from "../../contracts/passwords.ts";
import { AppConfigTag, DbTag, TxTag, db_run } from "../../services/deps.ts";
import { check_budget } from "../../services/ratelimit.ts";
import { bad_request, conflict, gone, internal } from "../../errors.ts";
import { enroll_device } from "./devices.ts";
import reserve from "../../db/queries/passwords/reserve.sql";
import request from "../../db/queries/passwords/request.sql";
import respond from "../../db/queries/passwords/respond.sql";
import response from "../../db/queries/passwords/response.sql";
import waiting from "../../db/queries/passwords/waiting.sql";
import lease from "../../db/queries/passwords/lease.sql";
import consume from "../../db/queries/passwords/consume.sql";

const expired = () => gone("request used or expired");
const time = Effect.map(AppConfigTag, (cfg) => new Date(cfg.now()).toISOString());

export const start = (input: typeof C.Exchange.Type, ip: string | null) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const cfg = yield* AppConfigTag;
    const now = cfg.now();
    yield* check_budget("passwords:exchange:" + (ip ?? "unknown"), 60, 20, now);
    if (request_id(input.recipient, input.credential_hash, input.intent) !== input.id) {
      return yield* Effect.fail(bad_request("invalid exchange"));
    }
    const expires_at = new Date(now + 5 * 60_000).toISOString();
    const created = yield* db_run(() => reserve.run(db, { ...input, expires_at }));
    if (created?.id !== input.id) return yield* Effect.fail(conflict("request exists"));
    return { id: input.id };
  });

export const details = (id: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const now = yield* time;
    const row = yield* db_run(() => request.run(db, { id, now }));
    if (!row) return yield* Effect.fail(expired());
    return row;
  });

export const decide = (profile_id: string, input: typeof C.Decision.Type) =>
  Effect.gen(function* () {
    const { id, device, response } = input;
    const now = yield* time;
    const pending = yield* details(id);
    const tx = yield* TxTag;
    return yield* tx.transaction(
      Effect.gen(function* () {
        const { db } = yield* DbTag;
        const row = yield* db_run(() =>
          respond.run(db, {
            id,
            now,
            response: JSON.stringify(response),
            revoked: response === null,
          }),
        );
        if (row?.id !== id) return yield* Effect.fail(expired());
        if (device && response)
          yield* enroll_device(profile_id, device.id, device.label, pending.credential_hash);
        return { id };
      }),
    );
  });

export const requests = (recipient: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const now = yield* time;
    return yield* db_run(() => waiting.run(db, { recipient, now }));
  });

export const release = (credential: string, ip: string | null) =>
  Effect.gen(function* () {
    const cfg = yield* AppConfigTag;
    yield* check_budget("passwords:release:" + (ip ?? "unknown"), 60, 600, cfg.now());
    const { db } = yield* DbTag;
    const now = yield* time;
    const [row] = yield* db_run(() => lease.run(db, { id: digest(credential), now }));
    if (!row) return yield* Effect.fail(gone("grant unavailable"));
    return yield* Schema.decodeUnknown(Schema.parseJson(C.Release))(row.envelope).pipe(
      Effect.mapError(() => internal("project environment unreadable")),
    );
  });

export const poll = (input: typeof C.Poll.Type, ip: string | null) =>
  Effect.gen(function* () {
    const cfg = yield* AppConfigTag;
    yield* check_budget("passwords:poll:" + (ip ?? "unknown"), 60, 600, cfg.now());
    const now = yield* time;
    const lookup = { id: input.id, credential_hash: digest(input.credential) };
    const tx = yield* TxTag;
    return yield* tx.transaction(
      Effect.gen(function* () {
        const { db } = yield* DbTag;
        const row = yield* db_run(() => response.run(db, { ...lookup, now }));
        if (!row) return yield* Effect.fail(expired());
        if (row.response === null) return { response: null, revoked: false };
        const used = yield* db_run(() => consume.run(db, lookup));
        if (used?.id !== input.id) return yield* Effect.fail(expired());
        const box = yield* Schema.decodeUnknown(Schema.parseJson(C.Reply.fields.response))(
          row.response,
        ).pipe(Effect.mapError(() => internal("response unavailable")));
        return { response: box, revoked: row.revoked };
      }),
    );
  });
