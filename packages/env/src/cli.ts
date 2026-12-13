import { Effect } from "effect";
import { arguments_of } from "./arguments.ts";
import { workspace } from "./workspace.ts";

const main = Effect.gen(function* () {
  const args = yield* arguments_of(process.argv.slice(2));
  if (args.action === "mcp") {
    const { serve } = yield* Effect.promise(() => import("./mcp.ts"));
    yield* serve;
    return 0;
  }
  return yield* workspace(args, (message) => process.stderr.write(message + "\n"));
});

Effect.runPromise(
  main.pipe(
    Effect.catch((error) =>
      Effect.sync(() => {
        process.stderr.write(error.message + "\n");
        return 1;
      }),
    ),
    Effect.catchCause(() =>
      Effect.sync(() => {
        process.stderr.write("Passwords couldn’t complete this operation.\n");
        return 1;
      }),
    ),
  ),
).then((code) => {
  process.exitCode = code;
});
