import { Effect } from "effect";
import { expect, it } from "vitest";
import { arguments_of, configuration } from "../src/arguments.ts";

it("keeps the child command intact and applies project options before the separator", async () => {
  const args = await Effect.runPromise(
    arguments_of([
      "run",
      "--only",
      "A,B,A",
      "--environment",
      "Staging",
      "--",
      "pnpm",
      "test",
      "--environment",
      "node",
    ]),
  );
  expect(args.child).toEqual(["pnpm", "test", "--environment", "node"]);
  const target = await Effect.runPromise(
    configuration(args, "/repo/site", { project: "Work", environment: "Dev", variables: ["C"] }),
  );
  expect(target).toEqual({ project: "Work", environment: "Staging", variables: ["A", "B"] });
});
it("requires an explicit child process and a safe duration", async () => {
  for (const argv of [
    ["run", "pnpm", "test"],
    ["grant", "--output", "outside", "--minutes", "Infinity"],
    ["types", "--remove-source"],
    ["run", "--check", "--", "node"],
    ["init", "--skip-types"],
  ]) {
    expect((await Effect.runPromise(Effect.flip(arguments_of(argv))))._tag).toBe("Invalid");
  }
});
