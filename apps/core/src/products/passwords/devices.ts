import { Effect, Option } from "effect";
import * as HttpServerRequest from "@effect/platform/HttpServerRequest";
import * as Headers from "@effect/platform/Headers";
import { digest, enrollment, valid_signature } from "@artisanstreet/passwords/protocol";
import type * as C from "../../contracts/passwords.ts";
import { AppConfigTag, DbTag, TxTag, db_run } from "../../services/deps.ts";
import { check_budget } from "../../services/ratelimit.ts";
import { conflict, forbidden, gone, not_found, unauthorized } from "../../errors.ts";
import account from "../../db/queries/passwords/account.sql";
import profile from "../../db/queries/passwords/profile.sql";
import register from "../../db/queries/passwords/register.sql";
import enroll from "../../db/queries/passwords/enroll.sql";
import authenticate_phone from "../../db/queries/phone/authenticate.sql";
import authenticate from "../../db/queries/passwords/authenticate.sql";
import devices from "../../db/queries/passwords/devices.sql";
import usage from "../../db/queries/passwords/usage.sql";
import heads from "../../db/queries/passwords/heads.sql";
import claim from "../../db/queries/passwords/claim.sql";
import lock_device from "../../db/queries/passwords/lock-device.sql";
import revoke from "../../db/queries/passwords/revoke.sql";

export const load_account = (id: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const result = yield* db_run(() => account.run(db, { account: id }));
    if (!result) return yield* Effect.fail(unauthorized());
    return result;
  });

export const load_profile = (id: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const result = yield* db_run(() => profile.run(db, { id }));
    if (!result) return yield* Effect.fail(not_found("Passwords identity not found"));
    return result;
  });

export const enroll_device = (
  profile_id: string,
  id: string,
  label: string,
  credential_hash: string,
) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const created = yield* db_run(() => enroll.run(db, { profile_id, id, label, credential_hash }));
    if (created?.id !== id) return yield* Effect.fail(conflict("device already registered"));
    return { id };
  });

export const register_identity = (owner: string, input: typeof C.Enroll.Type, approval?: string) =>
  Effect.gen(function* () {
    const { profile, device, label, credential_hash, signature } = input;
    const cfg = yield* AppConfigTag;
    yield* check_budget("passwords:enroll:" + owner, 600, 15, cfg.now());
    const valid = yield* Effect.try({
      try: () =>
        valid_signature(
          profile,
          "enroll",
          enrollment(owner, device, label, credential_hash),
          signature,
        ),
      catch: () => forbidden("invalid identity proof"),
    });
    if (!valid) return yield* Effect.fail(forbidden("invalid identity proof"));
    const tx = yield* TxTag;
    return yield* tx.transaction(
      Effect.gen(function* () {
        const { db } = yield* DbTag;
        if (approval) {
          const now = new Date(cfg.now()).toISOString();
          const used = yield* db_run(() =>
            claim.run(db, { id: approval, account: owner, label, now }),
          );
          if (used?.id !== approval) return yield* Effect.fail(gone("sync approval expired"));
        }
        const existing = yield* load_account(owner);
        if (existing.profile_id && existing.profile_id !== profile.id)
          return yield* Effect.fail(forbidden("use an approved device or recovery kit"));
        if (!existing.profile_id) {
          const added = yield* db_run(() => register.run(db, { ...profile, account: owner }));
          if (added?.id !== profile.id)
            return yield* Effect.fail(conflict("identity already registered"));
        }
        return yield* enroll_device(profile.id, device, label, credential_hash);
      }),
    );
  });

const authorize = (query: typeof authenticate | typeof authenticate_phone) =>
  Effect.gen(function* () {
    const req = yield* HttpServerRequest.HttpServerRequest;
    const header = Option.getOrElse(Headers.get(req.headers, "authorization"), () => "");
    const token = /^Passwords ([A-Za-z0-9_-]{43})$/.exec(header)?.[1];
    if (!token) return yield* Effect.fail(unauthorized("device authorization required"));
    const { db } = yield* DbTag;
    const [principal] = yield* db_run(() => query.run(db, { credential_hash: digest(token) }));
    if (!principal) return yield* Effect.fail(unauthorized("device authorization expired"));
    const cfg = yield* AppConfigTag;
    yield* check_budget("passwords:device:" + principal.id, 60, 240, cfg.now());
    return principal;
  });

export const device = authorize(authenticate);
export const phone = authorize(authenticate_phone);

export const status = Effect.gen(function* () {
  const current = yield* device;
  const { db } = yield* DbTag;
  const profile_id = current.profile_id;
  const rows = yield* db_run(() => devices.run(db, { profile_id }));
  const stats = yield* db_run(() => usage.run(db, { profile_id }));
  const vaults = yield* db_run(() => heads.run(db, { profile_id }));
  return {
    profile_id,
    device: current.id,
    usage: stats.map((row) => ({
      id: row.id,
      uses: row.uses,
      last_used_at: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
    })),
    vaults,
    devices: rows.map((row) => ({
      id: row.id,
      label: row.label,
      created_at: new Date(row.created_at).toISOString(),
      last_seen_at: new Date(row.last_seen_at).toISOString(),
    })),
  };
});

export const revoke_device = (profile_id: string, id: string) =>
  Effect.gen(function* () {
    const tx = yield* TxTag;
    return yield* tx.transaction(
      Effect.gen(function* () {
        const { db } = yield* DbTag;
        const locked = yield* db_run(() => lock_device.run(db, { profile_id, id }));
        if (locked?.id !== id) return yield* Effect.fail(not_found("device unavailable"));
        const result = yield* db_run(() => revoke.run(db, { profile_id, id }));
        if (result?.id !== id) return yield* Effect.fail(not_found("device used for sign-in"));
        return { id };
      }),
    );
  });
