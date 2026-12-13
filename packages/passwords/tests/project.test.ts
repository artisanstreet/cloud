import { Effect } from "effect";
import { expect, it } from "vitest";
import { dotenv, declarations } from "../src/project.ts";
import { Content } from "../src/model.ts";

it("extracts complete names, literal dollars and nested types without emitting values", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const imported = yield* dotenv(
        'DATABASE_URL="private"\nEMPTY=\nOPTIONS=\'{"metadata":{"token":"private","retry":5},"enabled":true}\'\nDATABASE_TOKEN=$DATABASE_URL',
        "Cloud",
        "Development",
      );
      const items = imported.map((item) => item.content).filter(Content.guards.Secret);
      expect(items.map((item) => item.value)).toEqual([
        "private",
        "",
        '{"metadata":{"token":"private","retry":5},"enabled":true}',
        "$DATABASE_URL",
      ]);
      const types = declarations(items);
      expect(types).toContain('"DATABASE_URL": string');
      expect(types).toContain('"metadata": { readonly "token": string; readonly "retry": number }');
      expect(types).not.toContain("private");
      expect(
        yield* Effect.flip(dotenv("NODE_OPTIONS=debug", "Cloud", "Development")),
      ).toMatchObject({ _tag: "Invalid" });
    }),
  ));
