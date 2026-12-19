import { Effect } from "effect";
import { type CoreError, unauthorized } from "../../errors.ts";
import { DbTag, TxTag, db_run } from "../../services/deps.ts";
import type { MachinePrincipal } from "../../services/machines.ts";
import active from "../../db/queries/editor/credentials/active.sql";

export const authorized = <A>(principal: MachinePrincipal, operation: Effect.Effect<A, CoreError, DbTag>) =>
  Effect.gen(function* () {
    const tx = yield* TxTag;
    return yield* tx.transaction(Effect.gen(function* () {
      const { db } = yield* DbTag;
      const machine = yield* db_run(() => active.run(db, principal));
      if (!machine) return yield* Effect.fail(unauthorized());
      return yield* operation;
    }));
  });
