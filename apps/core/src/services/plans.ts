import { Match } from "effect";

export type PlanTier = "free" | "go" | "pro" | "ultra";

const GIB = 1024 * 1024 * 1024;

export const plan_relay_limit_bytes = (plan: PlanTier): number =>
  Match.value(plan).pipe(
    Match.when("free", () => 10 * GIB),
    Match.when("go", () => 100 * GIB),
    Match.when("pro", () => 500 * GIB),
    Match.when("ultra", () => 2048 * GIB),
    Match.exhaustive,
  );

export const parse_plan = (raw: string | null | undefined): PlanTier =>
  Match.value(raw).pipe(
    Match.when("go", () => "go" as const),
    Match.when("pro", () => "pro" as const),
    Match.when("ultra", () => "ultra" as const),
    Match.orElse(() => "free" as const),
  );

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
