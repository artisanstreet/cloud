import { Data, Effect, Schema } from "effect";

export interface CoreFetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface CoreClientConfig {
  readonly fetcher?: CoreFetcher;
  readonly core_origin?: string;
  readonly internal_token?: string;
}

export class CoreCallError extends Data.TaggedError("CoreCallError")<{
  readonly status: number;
  readonly reason: string;
}> {}

export type Quota = Data.TaggedEnum<{
  Limited: { readonly remaining: number };
  Unlimited: {};
}>;
export const Quota = Data.taggedEnum<Quota>();

export type UsageOutcome = Data.TaggedEnum<{
  Recorded: { readonly quota: Quota };
  Unrecorded: {};
  Unknown: {};
}>;
export const UsageOutcome = Data.taggedEnum<UsageOutcome>();

const Allowance = Schema.Union(
  Schema.Struct({ kind: Schema.Literal("limited") }),
  Schema.Struct({ kind: Schema.Literal("unlimited") }),
);

const quota_from = (allowance: typeof Allowance.Type | undefined, remaining: number): Quota =>
  allowance?.kind === "unlimited" ? Quota.Unlimited() : Quota.Limited({ remaining: Math.max(0, remaining) });

const AdmitRespSchema = Schema.Struct({
  account_id: Schema.String,
  machine_id: Schema.String,
  role: Schema.Literal("client", "forge"),
  cnf_pub_x: Schema.String,
  quota_remaining_bytes: Schema.Number,
  allowance: Schema.optional(Allowance),
});

export interface AdmittedTicket {
  readonly role: "client" | "forge";
  readonly cnf_pub_x: string;
  readonly quota: Quota;
}

const UsageRespSchema = Schema.Struct({
  bytes_remaining: Schema.Number,
  allowance: Schema.optional(Allowance),
});

const post_core = (cfg: CoreClientConfig, path: string, body: unknown) =>
  Effect.tryPromise({
    try: async () => {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (cfg.internal_token) {
        headers["x-relay-internal-token"] = cfg.internal_token;
      }
      const init: RequestInit = { method: "POST", headers, body: JSON.stringify(body) };
      if (cfg.fetcher) {
        return cfg.fetcher.fetch(`https://core.internal${path}`, init);
      }
      const base = (cfg.core_origin ?? "").replace(/\/+$/, "");
      if (!base) throw new Error("CORE binding or CORE_ORIGIN is required");
      return fetch(`${base}${path}`, init);
    },
    catch: (cause) => new CoreCallError({ status: 503, reason: String(cause) }),
  });

export const admit_ticket = (
  cfg: CoreClientConfig,
  input: { readonly ticket: string; readonly account_id: string; readonly machine_id: string },
): Effect.Effect<AdmittedTicket, CoreCallError> =>
  Effect.gen(function* () {
    const res = yield* post_core(cfg, "/internal/relay/admit", {
      ticket: input.ticket,
      accountId: input.account_id,
      machineId: input.machine_id,
    });
    if (!res.ok) {
      return yield* Effect.fail(new CoreCallError({ status: res.status, reason: "admission rejected" }));
    }
    const json = yield* Effect.tryPromise({
      try: () => res.json() as Promise<unknown>,
      catch: () => new CoreCallError({ status: 502, reason: "invalid admit response" }),
    });
    return yield* Schema.decodeUnknown(AdmitRespSchema)(json).pipe(
      Effect.mapBoth({
        onFailure: () => new CoreCallError({ status: 502, reason: "admit schema mismatch" }),
        onSuccess: ({ role, cnf_pub_x, allowance, quota_remaining_bytes }): AdmittedTicket => ({
          role,
          cnf_pub_x,
          quota: quota_from(allowance, quota_remaining_bytes),
        }),
      }),
    );
  });

export const report_usage = (
  cfg: CoreClientConfig,
  input: { readonly account_id: string; readonly delta_bytes: number },
): Effect.Effect<UsageOutcome> =>
  Effect.gen(function* () {
    const res = yield* post_core(cfg, "/internal/relay/usage", {
      accountId: input.account_id,
      deltaBytes: input.delta_bytes,
    });
    if (!res.ok) {
      yield* Effect.logWarning("Core did not record relay usage", res.status);
      return res.status >= 500 ? UsageOutcome.Unrecorded() : UsageOutcome.Unknown();
    }
    const json = yield* Effect.tryPromise(() => res.json() as Promise<unknown>);
    const update = yield* Schema.decodeUnknown(UsageRespSchema)(json);
    return UsageOutcome.Recorded({ quota: quota_from(update.allowance, update.bytes_remaining) });
  }).pipe(
    Effect.catchAll((error) =>
      Effect.as(Effect.logWarning("Could not confirm relay usage with Core", error._tag), UsageOutcome.Unknown()),
    ),
  );
