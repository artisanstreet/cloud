import { CoreApi, type MachineInfo, type RelayQuotaResp } from "@artisanstreet/core-client";
import { Data, Effect } from "effect";

export type OverviewState = Data.TaggedEnum<{
  Loading: {};
  Ready: {
    readonly quota: RelayQuotaResp;
    readonly machines: ReadonlyArray<MachineInfo>;
  };
  Failed: { readonly message: string };
}>;

export const OverviewState = Data.taggedEnum<OverviewState>();

export const load_overview = Effect.gen(function* () {
  const api = yield* CoreApi;
  const [quota, machine_list] = yield* Effect.all([api.relay_quota, api.machines], { concurrency: 2 });
  return OverviewState.Ready({
    quota,
    machines: machine_list.machines,
  });
}).pipe(
  Effect.catch(() =>
    Effect.succeed(OverviewState.Failed({ message: "Could not load relay quota and enrolled machines." })),
  ),
);

export const revoke_enrolled_machine = (machine_id: string) =>
  Effect.gen(function* () {
    const api = yield* CoreApi;
    yield* api.revoke_machine(machine_id);
  }).pipe(Effect.ignore);

export const format_bytes = (bytes: number): string => {
  const safe = Math.max(0, bytes);
  const gib = 1024 ** 3;
  const mib = 1024 ** 2;
  const kib = 1024;
  if (safe >= gib) return `${(safe / gib).toFixed(1)} GB`;
  if (safe >= mib) return `${(safe / mib).toFixed(1)} MB`;
  if (safe >= kib) return `${(safe / kib).toFixed(0)} KB`;
  return `${safe} B`;
};

export const quota_percent = (used: number, limit: number): number => {
  if (limit <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((used / limit) * 100)));
};
