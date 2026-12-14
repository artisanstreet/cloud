import { Effect } from "effect";
import { it, expect } from "vitest";
import { plan_scripts, restore_scripts } from "../src/scripts.ts";

it("preserves script text, nesting, formatting and extra arguments across setup and removal", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const file =
        JSON.stringify(
          {
            name: "app",
            scripts: {
              dev: 'vite --host && echo "ready"',
              test: "pnpm test:unit",
              start: "node ./src/server.ts",
            },
            metadata: { scripts: { dev: "untouched" } },
          },
          null,
          "\t",
        ).replaceAll("\n", "\r\n") + "\r\n";
      const result = yield* plan_scripts(file);
      expect(result.names).toEqual(["dev", "start"]);
      expect(result.after).toContain('"artisan:dev": "vite --host && echo \\"ready\\""');
      expect((yield* plan_scripts(result.after)).after).toEqual(result.after);
      expect((yield* restore_scripts(result.after)).after).toEqual(file);
      const edited = result.after.replace("vite --host", "vite --port 5000");
      expect((yield* restore_scripts(edited)).after).toEqual(
        file.replace("vite --host", "vite --port 5000"),
      );
    }),
  ));

it("refuses ambiguous manifests and shell or lifecycle names, preserving existing aliases and edits", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const conflict = '{"scripts":{"dev":"vite","artisan:dev":"other"}}';
      expect((yield* plan_scripts(conflict)).after).toEqual(conflict);
      expect(yield* Effect.flip(plan_scripts(conflict, "dev"))).toHaveProperty("_tag", "Denied");
      for (const name of [
        "preinstall",
        "dev && other",
        "dev;env",
        "dev,postinstall",
        "artisan:dev",
        "preartisan:dev",
        "PostArtisan:start",
      ]) {
        expect(yield* Effect.flip(plan_scripts(conflict, name))).toHaveProperty("_tag", "Invalid");
      }
      expect(
        yield* Effect.flip(plan_scripts('{"scripts":{"dev":"one","dev":"other"}}')),
      ).toHaveProperty("_tag", "Invalid");
      const edited = '{"scripts":{"dev":"changed","artisan:dev":"vite"}}';
      expect((yield* restore_scripts(edited)).after).toEqual(edited);
      const existing =
        '{"scripts":{"dev":"pnpm exec artisan-passwords run -- vite","start":"node server.ts","preartisan:start":"pnpm build"}}';
      expect((yield* plan_scripts(existing)).after).toEqual(existing);
      const sorted =
        '{"scripts":{"artisan:dev":"vite","dev":"artisan-passwords run -- pnpm run artisan:dev","test":"test"}}';
      expect((yield* restore_scripts(sorted)).after).toEqual(
        '{"scripts":{"dev":"vite","test":"test"}}',
      );
    }),
  ));
