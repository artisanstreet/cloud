import { Effect } from "effect";
import { link_id } from "@artisanstreet/passwords/protocol";
import type * as C from "../../contracts/passwords.ts";
import { AppConfigTag, DbTag, db_run } from "../../services/deps.ts";
import { check_budget } from "../../services/ratelimit.ts";
import { conflict, gone } from "../../errors.ts";
import { load_account, register_identity } from "./devices.ts";
import allow from "../../db/queries/passwords/authorize.sql";
import lookup from "../../db/queries/passwords/approved.sql";

export const authorize = (account: string, input: typeof C.Authorization.Type) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const now = (yield* AppConfigTag).now();
    yield* check_budget("passwords:authorize:" + account, 600, 15, now);
    const expires_at = new Date(now + 300000).toISOString();
    const row = yield* db_run(() => allow.run(db, { ...input, account, expires_at }));
    if (row?.id !== input.id) return yield* Effect.fail(conflict("link already approved"));
    return row;
  });

const owner = (proof: typeof C.Linking.Type, ip: string | null) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const now = (yield* AppConfigTag).now();
    yield* check_budget("passwords:link:" + (ip ?? "unknown"), 60, 600, now);
    const id = link_id(proof);
    const row = yield* db_run(() =>
      lookup.run(db, { id, label: proof.label, now: new Date(now).toISOString() }),
    );
    return row ? { id, account: row.account_id } : null;
  });

export const approved = (input: typeof C.Linking.Type, ip: string | null) =>
  Effect.gen(function* () {
    const approval = yield* owner(input, ip);
    return { account: approval ? yield* load_account(approval.account) : null };
  });

export const connect = (input: typeof C.Connect.Type, ip: string | null) =>
  Effect.gen(function* () {
    const { verifier, ...enrollment } = input;
    const approval = yield* owner(
      {
        device: input.device,
        label: input.label,
        credential_hash: input.credential_hash,
        profile_id: input.profile.id,
        verifier,
      },
      ip,
    );
    if (!approval) return yield* Effect.fail(gone("sync approval unavailable"));
    return yield* register_identity(approval.account, enrollment, approval.id);
  });
