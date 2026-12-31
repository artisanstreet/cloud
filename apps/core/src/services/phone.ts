import { Effect, Schema } from "effect";
import {
  phone_message,
  phone_recovery_hash,
  valid_signature,
} from "@artisanstreet/passwords/protocol";
import * as C from "../contracts/passwords.ts";
import { base64url_encode, random_bytes } from "../crypto.ts";
import { conflict, forbidden, gone, internal, unauthorized } from "../errors.ts";
import { AppConfigTag, DbTag, TxTag, db_run } from "./deps.ts";
import { check_budget } from "./ratelimit.ts";
import { record } from "./activity.ts";
import { notify, SecurityNotice } from "./notices.ts";
import { browser_of, country_code_of, device_of } from "./session-device.ts";
import lock_account from "../db/queries/accounts/lock-account.sql";
import enrolled from "../db/queries/phone/enrolled.sql";
import connected from "../db/queries/phone/pairing.sql";
import remove from "../db/queries/phone/disable.sql";
import enable from "../db/queries/phone/enable.sql";
import issue from "../db/queries/phone/issue.sql";
import answer from "../db/queries/phone/answer.sql";
import request from "../db/queries/phone/request.sql";
import pending from "../db/queries/phone/pending.sql";
import current from "../db/queries/phone/current.sql";
import find_status from "../db/queries/phone/status.sql";
import clear from "../db/queries/phone/clear.sql";
import disconnect from "../db/queries/phone/disconnect.sql";
import reset from "../db/queries/phone/reset.sql";
import consume from "../db/queries/phone/consume.sql";
import user from "../db/queries/phone/user.sql";

type Source = { readonly agent: string | null; readonly country: string | undefined };
type Approval = (typeof C.Phone.Type)["challenge"];
type Challenge = NonNullable<Approval>;
type Setup = typeof C.PhoneSetup.Type;
type Progress = typeof C.Progress.Type;

const iso = (now: number) => new Date(now).toISOString();
const describe = (source: Source) =>
  [browser_of(source.agent), device_of(source.agent)].filter(Boolean).join(" · ") || "Web browser";
const missing = () => gone("approval expired or unavailable");
const mismatch = () => forbidden("phone approval required");
const clock = Effect.map(AppConfigTag, (cfg) => cfg.now());
const challenge = Schema.NullOr(C.Challenge);

const decode = (value: unknown) =>
  Schema.decodeUnknown(challenge)(value).pipe(
    Effect.mapError(() => internal("phone challenge is invalid")),
  );
const progress = (row: { id: string; state: string; expires_at: string }, now: number) =>
  Schema.decodeUnknown(C.Progress)({
    ...row,
    expires_at: iso(Date.parse(row.expires_at)),
    state: Date.parse(row.expires_at) <= now ? "expired" : row.state,
  }).pipe(Effect.mapError(() => internal("phone status is invalid")));

const account_lock = (id: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const account = yield* db_run(() => lock_account.run(db, { id }));
    if (account?.id !== id) return yield* Effect.fail(unauthorized());
  });

const device_key = (account: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    return yield* db_run(() => enrolled.run(db, { account }));
  });

type NewChallenge = {
  readonly account: string;
  readonly device: string;
  readonly factor: string | null;
  readonly action: Challenge["action"];
  readonly binding: string | null;
  readonly recovery_hash: string | null;
  readonly source: Source;
  readonly until: number;
};

const create = (input: NewChallenge) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const { source, until, ...fields } = input;
    const id = base64url_encode(random_bytes(32));
    const expires_at = iso(until);
    const created = yield* db_run(() =>
      issue.run(db, {
        ...fields,
        id,
        requester: describe(source),
        country: country_code_of(source.country),
        expires_at,
      }),
    );
    if (created?.id !== id) return yield* Effect.fail(conflict("request already started"));
    return { id, expires_at, state: "pending" } satisfies Progress;
  });

export const setup = (account: string, input: Setup, source: Source) =>
  Effect.gen(function* () {
    const now = yield* clock;
    yield* check_budget("phone:setup:" + account, 600, 12, now);
    const tx = yield* TxTag;
    return yield* tx.transaction(
      Effect.gen(function* () {
        const { db } = yield* DbTag;
        yield* account_lock(account);
        const target = yield* db_run(() => connected.run(db, { account, device: input.device }));
        if (target?.id !== input.device) return yield* Effect.fail(mismatch());
        const existing = yield* device_key(account);
        if (input.action === "enable" && existing)
          return yield* Effect.fail(conflict("a phone is already enrolled"));
        if (input.action === "disable" && existing?.device_id !== input.device)
          return yield* Effect.fail(mismatch());
        yield* db_run(() => clear.run(db, { account }));
        return yield* create({
          account,
          device: input.device,
          factor: existing?.id ?? null,
          action: input.action,
          binding: null,
          recovery_hash: input.action === "enable" ? input.recovery_hash : null,
          source,
          until: now + 300000,
        });
      }),
    );
  });

export const setup_progress = (account: string, id: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const row = yield* db_run(() => find_status.run(db, { account, id }));
    if (!row) return yield* Effect.fail(missing());
    return yield* progress(row, yield* clock);
  });

export const inbox = (account: string, device: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const now = iso(yield* clock);
    const key = yield* device_key(account);
    const row = yield* db_run(() => pending.run(db, { account, device, now }));
    return {
      device: key?.device_id ?? null,
      challenge: yield* decode(
        row ? { ...row, expires_at: iso(Date.parse(row.expires_at)) } : null,
      ),
    };
  });

export const respond = (account: string, device: string, input: typeof C.PhoneAnswer.Type) =>
  Effect.gen(function* () {
    const tx = yield* TxTag;
    const now = iso(yield* clock);
    const { id, signature, key } = input;
    const answered = yield* tx.transaction(
      Effect.gen(function* () {
        const { db } = yield* DbTag;
        yield* account_lock(account);
        const row = yield* db_run(() => request.run(db, { account, device, now, id }));
        if (!row) return yield* Effect.fail(missing());
        const task = yield* decode({ ...row, expires_at: iso(Date.parse(row.expires_at)) });
        if (!task) return yield* Effect.fail(missing());
        const active = yield* device_key(account);
        if ((active?.id ?? null) !== task.factor_id || (active && active.device_id !== device))
          return yield* Effect.fail(mismatch());
        if (signature) {
          const profile = task.action === "enable" ? key : active;
          if (!profile || (task.action !== "enable" && key)) return yield* Effect.fail(mismatch());
          const verified = yield* Effect.try({
            try: () => valid_signature(profile, "phone", phone_message(task), signature),
            catch: mismatch,
          });
          if (!verified) return yield* Effect.fail(mismatch());
          if (task.action === "enable") {
            const recovery_hash = task.recovery_hash;
            if (!recovery_hash || !key) return yield* Effect.fail(mismatch());
            const added = yield* db_run(() =>
              enable.run(db, { account, device, ...key, recovery_hash }),
            );
            if (added?.id !== key.id) return yield* Effect.fail(conflict("phone already enrolled"));
          }
          if (task.action === "disable") {
            if (!active) return yield* Effect.fail(mismatch());
            const removed = yield* db_run(() => remove.run(db, { account, id: active.id }));
            if (removed?.id !== active.id) return yield* Effect.fail(mismatch());
          }
        }
        const state = signature ? "approved" : "declined";
        const updated = yield* db_run(() => answer.run(db, { id, state, now }));
        if (updated?.id !== id) return yield* Effect.fail(missing());
        yield* record(account, "phone." + task.action + "." + state, {
          detail: { device: task.requester, country: task.country },
        });
        return { id, turned_off: task.action === "disable" && state === "approved" };
      }),
    );
    if (answered.turned_off) yield* notify(account, SecurityNotice.TwoStepOff());
    return { id: answered.id };
  });

export const sign_in = (
  account: string,
  binding: string,
  action: "email" | "google" | "github",
  expires_at: string,
  source: Source,
) =>
  Effect.gen(function* () {
    const tx = yield* TxTag;
    const now = yield* clock;
    yield* check_budget("phone:poll:" + account, 60, 120, now);
    return yield* tx.transaction(
      Effect.gen(function* () {
        const { db } = yield* DbTag;
        yield* account_lock(account);
        const key = yield* device_key(account);
        if (!key) return { active: null };
        const recipient = yield* db_run(() => user.run(db, { account }));
        if (!recipient) return yield* Effect.fail(mismatch());
        const row = yield* db_run(() => current.run(db, { binding, account, factor: key.id }));
        const status = row
          ? yield* progress(row, now)
          : yield* create({
              account,
              device: key.device_id,
              factor: key.id,
              action,
              binding,
              recovery_hash: null,
              source,
              until: Math.min(now + 300000, Date.parse(expires_at)),
            });
        return {
          active: { ...status, label: recipient.label, totp_enabled: recipient.totp_enabled },
        };
      }),
    );
  });

export const accept = (account: string, binding: string, id: string, now_ms: number) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const [used] = yield* db_run(() => consume.run(db, { id, account, binding, now: iso(now_ms) }));
    if (used?.id !== id) return yield* Effect.fail(mismatch());
  });

export const recover = (account: string, code: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    yield* account_lock(account);
    const hash = phone_recovery_hash(code);
    const restored = yield* db_run(() => reset.run(db, { account, hash }));
    if (!restored?.device_id) return yield* Effect.fail(mismatch());
    const lost = yield* db_run(() => disconnect.run(db, { device: restored.device_id }));
    if (lost?.id !== restored.device_id) return yield* Effect.fail(mismatch());
    yield* record(account, "phone.recovered", {});
  });
