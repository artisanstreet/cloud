import { Effect } from "effect";
import type { Subscription } from "../contracts/v1.ts";
import assign_plan from "../db/queries/accounts/assign-plan.sql";
import { not_found } from "../errors.ts";
import { record } from "./activity.ts";
import { DbTag, db_run } from "./deps.ts";
import { entitlements_of, extensions_of } from "./plans.ts";

export const assign_subscription = (opts: { readonly account: string; readonly subscription: Subscription }) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const { kind } = opts.subscription;
    const extensions = extensions_of(opts.subscription);
    const [account] = yield* db_run(() =>
      assign_plan.run(db, { account: opts.account.toLowerCase(), plan: kind, plan_extensions: [...extensions] }),
    );
    if (!account) return yield* Effect.fail(not_found("account not found"));
    yield* record(account.id, "plan.assigned", { detail: { plan: kind, extensions } });
    return {
      account_id: account.id,
      email: account.email,
      subscription: opts.subscription,
      ...entitlements_of(opts.subscription),
    };
  });
