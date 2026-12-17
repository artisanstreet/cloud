import { Effect } from "effect";
import { latest_bundle_meta } from "./config.ts";

export const editor_config_version = (account_id: string) =>
  Effect.gen(function* () {
    const latest = yield* latest_bundle_meta(account_id);
    return latest?.version ?? null;
  });
