import { Context, Data, Effect, Layer } from "effect";
import { base64url_encode, random_bytes, sha256_hex } from "../crypto.ts";
import { bad_request, CoreError, forbidden, unauthorized } from "../errors.ts";
import { AppConfigTag, DbTag, db_run } from "./deps.ts";
import { current_period, parse_plan, period_resets_at, plan_relay_limit_bytes, type PlanTier } from "./plans.ts";
import get_machine_by_id from "../db/queries/machines/get-machine-by-id.sql";
import insert_relay_ticket from "../db/queries/relay/insert-relay-ticket.sql";
import redeem_direct_ticket from "../db/queries/relay/redeem-direct-ticket.sql";
import redeem_relay_ticket from "../db/queries/relay/redeem-relay-ticket.sql";
import get_monthly_usage from "../db/queries/relay/get-monthly-usage.sql";
import add_monthly_usage from "../db/queries/relay/add-monthly-usage.sql";
import get_account_plan from "../db/queries/relay/get-account-plan.sql";
import find_relay_peer from "../db/queries/relay/find-relay-peer.sql";
import list_active_machine_ids from "../db/queries/machines/list-active-machine-ids.sql";

const RELAY_TICKET_TTL_SECONDS = 30;
const RELAY_PEER_WINDOW_SECONDS = 300;
const DEFAULT_RELAY_ORIGIN = "https://relay.editor.artisan.st";
const RELAY_KICK_TIMEOUT = "5 seconds";

export type RelayKickFailure = Data.TaggedEnum<{
  Transport: { readonly cause: unknown };
  Rejected: { readonly status: number };
  TimedOut: {};
}>;
export const RelayKickFailure = Data.taggedEnum<RelayKickFailure>();

export class RelayKickError extends Data.TaggedError("RelayKickError")<{
  readonly account_id: string;
  readonly machine_id: string;
  readonly failure: RelayKickFailure;
}> {}

export interface RelayFetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface RelayKickClient {
  readonly kick: (account_id: string, machine_id: string) => Effect.Effect<void, RelayKickError>;
}

export class RelayKickTag extends Context.Tag("RelayKick")<RelayKickTag, RelayKickClient>() {}

export const relay_kick_noop = Layer.succeed(RelayKickTag, {
  kick: () => Effect.void,
});

export const relay_kick_fetcher = (fetcher: RelayFetcher, origin: string, internal_token: string) =>
  Layer.succeed(RelayKickTag, {
    kick: (account_id: string, machine_id: string) => {
      const failed = (failure: RelayKickFailure) => new RelayKickError({ account_id, machine_id, failure });
      return Effect.tryPromise({
        try: (signal) =>
          fetcher.fetch(
            `${origin.replace(/\/+$/, "")}/internal/kick/${encodeURIComponent(account_id)}/${encodeURIComponent(machine_id)}`,
            { method: "DELETE", headers: { "x-relay-internal-token": internal_token }, signal },
          ),
        catch: (cause) => failed(RelayKickFailure.Transport({ cause })),
      }).pipe(
        Effect.timeoutFail({ duration: RELAY_KICK_TIMEOUT, onTimeout: () => failed(RelayKickFailure.TimedOut()) }),
        Effect.filterOrFail(
          (response) => response.ok,
          (response) => failed(RelayKickFailure.Rejected({ status: response.status })),
        ),
        Effect.asVoid,
      );
    },
  });

const log_kick_failure = (error: RelayKickError) =>
  Effect.logWarning("relay kick failed").pipe(
    Effect.annotateLogs({
      account_id: error.account_id,
      machine_id: error.machine_id,
      ...RelayKickFailure.$match(error.failure, {
        Transport: ({ cause }) => ({ reason: "transport", cause: cause instanceof Error ? cause.name : typeof cause }),
        Rejected: ({ status }) => ({ reason: "rejected", status }),
        TimedOut: () => ({ reason: "timed_out" }),
      }),
    }),
  );

export const disconnect_machines = (account_id: string, machine_ids: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const relay = yield* RelayKickTag;
    yield* Effect.forEach(
      machine_ids,
      (machine_id) => relay.kick(account_id, machine_id).pipe(Effect.catchAll(log_kick_failure)),
      { concurrency: 8, discard: true },
    );
  });

export const disconnect_account = (account_id: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const machines = yield* db_run(() => list_active_machine_ids.run(db, { account_id }));
    yield* disconnect_machines(account_id, machines.map(({ id }) => id));
  });

export interface QuotaSnapshot {
  readonly plan: PlanTier;
  readonly period: string;
  readonly bytes_used: number;
  readonly bytes_limit: number;
  readonly bytes_remaining: number;
  readonly resets_at: string;
}

const to_number = (raw: string | number | bigint | null | undefined): number => {
  if (raw == null) return 0;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

export const quota_for_account = (account_id: string): Effect.Effect<QuotaSnapshot, CoreError, DbTag | AppConfigTag> =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const cfg = yield* AppConfigTag;
    const now_ms = cfg.now();
    const period = current_period(now_ms);
    const account_row = yield* db_run(() => get_account_plan.run(db, { account_id }));
    if (!account_row) return yield* Effect.fail(forbidden("account unavailable"));
    const plan = parse_plan(account_row.plan);
    const usage_row = yield* db_run(() => get_monthly_usage.run(db, { account_id, period }));
    const bytes_used = to_number(usage_row?.bytes_used);
    const bytes_limit = plan_relay_limit_bytes(plan);
    const bytes_remaining = Math.max(0, bytes_limit - bytes_used);
    return {
      plan,
      period,
      bytes_used,
      bytes_limit,
      bytes_remaining,
      resets_at: period_resets_at(now_ms),
    };
  });

const available_quota = (account_id: string) =>
  quota_for_account(account_id).pipe(
    Effect.filterOrFail(
      (quota) => quota.bytes_remaining > 0,
      () => new CoreError("quota_exceeded", "monthly relay transfer quota exceeded"),
    ),
  );

export const issue_relay_ticket = (opts: {
  readonly account_id: string;
  readonly machine_id: string;
  readonly role: "client" | "forge";
  readonly cnf_pub_x: string;
}) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const cfg = yield* AppConfigTag;
    const machine = yield* db_run(() => get_machine_by_id.run(db, { id: opts.machine_id }));
    if (!machine || machine.account_id !== opts.account_id || machine.revoked_at) {
      return yield* Effect.fail(forbidden("machine not active in this account"));
    }
    const quota = yield* available_quota(opts.account_id);
    const ticket = `rtk_${base64url_encode(random_bytes(32))}`;
    const token_hash = sha256_hex(ticket);
    const expires_at = new Date(cfg.now() + RELAY_TICKET_TTL_SECONDS * 1000).toISOString();
    yield* db_run(() =>
      insert_relay_ticket.run(db, {
        token_hash,
        account_id: opts.account_id,
        machine_id: opts.machine_id,
        role: opts.role,
        cnf_pub_x: opts.cnf_pub_x,
        expires_at,
      }),
    );
    const relay_origin = (cfg.relay_origin ?? DEFAULT_RELAY_ORIGIN).replace(/\/+$/, "");
    const relay_url = relay_origin.replace(/^https:\/\//, "wss://").replace(/^http:\/\//, "ws://");
    return {
      ticket,
      expires_at,
      relay_url,
      quota,
    };
  });

export const admit_relay_ticket = (opts: {
  readonly ticket: string;
  readonly account_id: string;
  readonly machine_id: string;
}) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    if (!opts.ticket.startsWith("rtk_")) {
      return yield* Effect.fail(unauthorized("invalid relay ticket"));
    }
    const token_hash = sha256_hex(opts.ticket);
    const redeemed = yield* db_run(() => redeem_relay_ticket.run(db, { token_hash }));
    if (!redeemed) {
      return yield* Effect.fail(unauthorized("invalid or expired relay ticket"));
    }
    if (redeemed.account_id !== opts.account_id || redeemed.machine_id !== opts.machine_id) {
      return yield* Effect.fail(forbidden("relay ticket scope mismatch"));
    }
    const machine = yield* db_run(() => get_machine_by_id.run(db, { id: redeemed.machine_id }));
    if (!machine || machine.account_id !== redeemed.account_id || machine.revoked_at) {
      return yield* Effect.fail(forbidden("machine revoked"));
    }
    const quota = yield* available_quota(redeemed.account_id);
    return {
      account_id: redeemed.account_id,
      machine_id: redeemed.machine_id,
      role: redeemed.role as "client" | "forge",
      cnf_pub_x: redeemed.cnf_pub_x,
      quota_remaining_bytes: quota.bytes_remaining,
    };
  });

export const verify_relay_peer = (opts: {
  readonly account_id: string;
  readonly machine_id: string;
  readonly cnf_pub_x: string;
  readonly direct_ticket_hash: string | undefined;
}) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const cfg = yield* AppConfigTag;
    const token_hash = opts.direct_ticket_hash;
    if (token_hash !== undefined) {
      const now = new Date(cfg.now()).toISOString();
      const redeemed = yield* db_run(() =>
        redeem_direct_ticket.run(db, {
          token_hash,
          now,
          account_id: opts.account_id,
          machine_id: opts.machine_id,
          cnf_pub_x: opts.cnf_pub_x,
        }),
      );
      if (!redeemed) return yield* Effect.fail(forbidden("unknown direct peer"));
      yield* available_quota(redeemed.account_id);
      return { account_id: redeemed.account_id };
    }
    const since = new Date(cfg.now() - RELAY_PEER_WINDOW_SECONDS * 1000).toISOString();
    const peer = yield* db_run(() =>
      find_relay_peer.run(db, { machine_id: opts.machine_id, cnf_pub_x: opts.cnf_pub_x, since }),
    );
    if (!peer || peer.account_id !== opts.account_id) {
      return yield* Effect.fail(forbidden("unknown relay peer"));
    }
    return { account_id: peer.account_id };
  });

export const record_relay_usage = (opts: {
  readonly account_id: string;
  readonly delta_bytes: number;
}) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const cfg = yield* AppConfigTag;
    if (!Number.isInteger(opts.delta_bytes) || opts.delta_bytes < 0) {
      return yield* Effect.fail(bad_request("delta_bytes must be a non-negative integer"));
    }
    const now_ms = cfg.now();
    const period = current_period(now_ms);
    const account_row = yield* db_run(() => get_account_plan.run(db, { account_id: opts.account_id }));
    if (!account_row) return yield* Effect.fail(forbidden("account unavailable"));
    const plan = parse_plan(account_row.plan);
    const bytes_limit = plan_relay_limit_bytes(plan);
    const updated = yield* db_run(() =>
      add_monthly_usage.run(db, {
        account_id: opts.account_id,
        period,
        delta_bytes: String(opts.delta_bytes),
      }),
    );
    const bytes_used = to_number(updated?.bytes_used);
    return {
      plan,
      period,
      bytes_used,
      bytes_limit,
      bytes_remaining: Math.max(0, bytes_limit - bytes_used),
      resets_at: period_resets_at(now_ms),
    };
  });
