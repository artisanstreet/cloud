import { Array, Match, Schema } from "effect";
import {
  Subscription,
  type Allowance,
  type Capabilities,
  type LegacyPlanTier,
  type PlanExtension,
} from "../contracts/v1.ts";

const GIB = 1024 ** 3;
const TIB = 1024 ** 4;

export interface Entitlements {
  readonly allowance: Allowance;
  readonly capabilities: Capabilities;
}

const limited = (bytes: number, remote_desktop: boolean): Entitlements => ({
  allowance: { kind: "limited", bytes },
  capabilities: { remote_desktop },
});

const FREE_BYTES = 10 * GIB;
const INFINITE_BYTES = 100 * TIB;

const extension_grants: Record<PlanExtension, { readonly bytes: number; readonly remote_desktop: boolean }> = {
  adr: { bytes: TIB, remote_desktop: true },
};

const with_extensions = (extensions: ReadonlyArray<PlanExtension>): Entitlements => {
  const grants = Array.dedupe(extensions).map((extension) => extension_grants[extension]);
  return limited(
    Math.max(FREE_BYTES, ...grants.map((grant) => grant.bytes)),
    grants.some((grant) => grant.remote_desktop),
  );
};

export const entitlements_of = (subscription: Subscription): Entitlements =>
  Match.value(subscription).pipe(
    Match.discriminatorsExhaustive("kind")({
      free: () => limited(FREE_BYTES, false),
      plus: ({ extensions }) => with_extensions(extensions),
      infinite: () => limited(INFINITE_BYTES, true),
      staff: (): Entitlements => ({ allowance: { kind: "unlimited" }, capabilities: { remote_desktop: true } }),
    }),
  );

export const legacy_plan_of = (subscription: Subscription): LegacyPlanTier =>
  Match.value(subscription).pipe(
    Match.discriminatorsExhaustive("kind")({
      free: () => "free" as const,
      plus: () => "pro" as const,
      infinite: () => "ultra" as const,
      staff: () => "ultra" as const,
    }),
  );

export const extensions_of = (subscription: Subscription): ReadonlyArray<PlanExtension> =>
  subscription.kind === "plus" ? Array.dedupe(subscription.extensions) : [];

export const subscription_of = (row: {
  readonly plan: string;
  readonly plan_extensions: ReadonlyArray<string | null>;
}): Subscription => Schema.decodeUnknownSync(Subscription)({ kind: row.plan, extensions: row.plan_extensions });

const allowance_bytes = (allowance: Allowance): number =>
  allowance.kind === "unlimited" ? Number.MAX_SAFE_INTEGER : allowance.bytes;

export const is_exhausted = (allowance: Allowance, bytes_used: number): boolean =>
  allowance.kind === "limited" && bytes_used >= allowance.bytes;

export const quota_of = (subscription: Subscription, bytes_used: number, now_ms: number) => {
  const { allowance } = entitlements_of(subscription);
  const bytes_limit = allowance_bytes(allowance);
  return {
    plan: legacy_plan_of(subscription),
    subscription,
    allowance,
    period: current_period(now_ms),
    bytes_used,
    bytes_limit,
    bytes_remaining: allowance.kind === "unlimited" ? bytes_limit : Math.max(0, bytes_limit - bytes_used),
    resets_at: period_resets_at(now_ms),
  };
};

export const current_period = (now_ms: number): string => {
  const d = new Date(now_ms);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
};

export const period_resets_at = (now_ms: number): string => {
  const d = new Date(now_ms);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 0, 0, 0, 0)).toISOString();
};
