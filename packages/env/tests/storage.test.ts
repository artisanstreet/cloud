import { Effect } from "effect";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { Secret } from "@artisanstreet/passwords";
import { declare, environment_file } from "../src/storage.ts";

const project = Effect.tryPromise(() => mkdtemp(join(tmpdir(), "passwords-project-")));
const dispose = (root: string) => Effect.promise(() => rm(root, { recursive: true, force: true }));
const settings = (value: string) =>
  Secret.make({
    project: "App",
    environment: "Local",
    variable: "SETTINGS",
    value,
    format: "json",
  });

it("detects shape changes without exposing values or rewriting the declaration during a check", () =>
  Effect.runPromise(
    Effect.acquireUseRelease(
      project,
      (root) =>
        Effect.gen(function* () {
          const file = join(root, "artisan-env.d.ts");
          const read = Effect.tryPromise(() => readFile(file, "utf8"));
          const first = settings('{"options":[5,true],"token":"private"}');
          const same = settings('{"token":"rotated","options":[false,4]}');
          const next = settings('{"options":[7],"token":"rotated","region":{"name":"private"}}');
          yield* declare(root, [first]);
          const before = yield* read;
          yield* Effect.tryPromise(() => mkdir(join(root, "src")));
          expect(yield* declare(root, [same])).toBe(false);
          expect(yield* Effect.flip(declare(root, [next], "check"))).toHaveProperty(
            "_tag",
            "Denied",
          );
          expect(yield* read).toBe(before);
          expect(yield* declare(root, [next])).toBe(true);
          const after = yield* read;
          expect(after).toContain('"region": { readonly "name": string }');
          expect(after).not.toMatch(/private|rotated/);
          expect(yield* declare(root, [next], "check")).toBe(false);
          const custom = "declare const owned: unique symbol";
          yield* Effect.tryPromise(() => writeFile(file, custom));
          expect(yield* Effect.flip(declare(root, [next]))).toHaveProperty("_tag", "Denied");
          expect(yield* read).toBe(custom);
        }),
      dispose,
    ),
  ));

it("keeps template values out of setup and prefers an explicit or local source", () =>
  Effect.runPromise(
    Effect.acquireUseRelease(
      project,
      (root) =>
        Effect.gen(function* () {
          yield* Effect.tryPromise(() =>
            writeFile(join(root, ".env.example"), "API_KEY=decoy\nCLIENT=other\n"),
          );
          expect(yield* environment_file(root, undefined, false)).toMatchObject({
            names: ["API_KEY", "CLIENT"],
            raw: null,
          });
          expect(yield* environment_file(root, undefined, false, false)).toMatchObject({
            names: [],
            raw: null,
          });
          expect(yield* Effect.flip(environment_file(root, ".env.example", true))).toHaveProperty(
            "_tag",
            "Denied",
          );
          yield* Effect.tryPromise(() => writeFile(join(root, ".env"), "REAL=local"));
          expect(yield* environment_file(root, undefined, false)).toMatchObject({
            names: [],
            raw: "REAL=local",
          });
          expect(yield* environment_file(root, ".env.example", false)).toMatchObject({
            names: ["API_KEY", "CLIENT"],
            raw: null,
          });
        }),
      dispose,
    ),
  ));
