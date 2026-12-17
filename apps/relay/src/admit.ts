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

const AdmitRespSchema = Schema.Struct({
  account_id: Schema.String,
  machine_id: Schema.String,
  role: Schema.Literal("client", "forge"),
  cnf_pub_x: Schema.String,
  quota_remaining_bytes: Schema.Number,
});

export type AdmittedTicket = typeof AdmitRespSchema.Type;

const UsageRespSchema = Schema.Struct({
  bytes_remaining: Schema.Number,
});

export type UsageQuotaUpdate = typeof UsageRespSchema.Type;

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
      Effect.mapError(() => new CoreCallError({ status: 502, reason: "admit schema mismatch" })),
    );
  });

export const report_usage = (
  cfg: CoreClientConfig,
  input: { readonly account_id: string; readonly delta_bytes: number },
): Effect.Effect<UsageQuotaUpdate | null> => {
  if (input.delta_bytes <= 0) return Effect.succeed(null);
  return Effect.gen(function* () {
    const res = yield* post_core(cfg, "/internal/relay/usage", {
      accountId: input.account_id,
      deltaBytes: input.delta_bytes,
    });
    if (!res.ok) {
      return yield* Effect.fail(new CoreCallError({ status: res.status, reason: "usage report rejected" }));
    }
    const json = yield* Effect.tryPromise({
      try: () => res.json() as Promise<unknown>,
      catch: () => new CoreCallError({ status: 502, reason: "invalid usage response" }),
    });
    return yield* Schema.decodeUnknown(UsageRespSchema)(json).pipe(
      Effect.mapError(() => new CoreCallError({ status: 502, reason: "usage schema mismatch" })),
    );
  }).pipe(Effect.catchAll(() => Effect.succeed(null)));
};
