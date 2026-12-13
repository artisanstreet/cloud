import { Effect } from "effect";
import { expect, it } from "vitest";
import { dotenv, dotenv_names, declarations } from "../src/project.ts";
import { Content } from "../src/model.ts";

it("recognizes template names across quoted newlines and refuses ambiguous or unsafe entries", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const input =
        '# example\r\nexport CERTIFICATE="alpha\r\nPATH=not-a-variable\r\nomega" # comment\r\nUSER_ID=\r\nJSON_DATA=\'{"id": "test"}\'';
      expect(yield* dotenv_names(input)).toEqual(["CERTIFICATE", "USER_ID", "JSON_DATA"]);
      const found = (yield* dotenv(input, "Site", "Dev"))
        .map((entry) => entry.content)
        .filter(Content.guards.Secret);
      expect(found.map((v) => v.value)).toEqual([
        "alpha\nPATH=not-a-variable\nomega",
        "",
        '{"id": "test"}',
      ]);
      for (const value of [
        "A=one\nA=two",
        'A="missing-end',
        "A=value\nskip me",
        "A=1\nNODE_OPTIONS=other",
        "A='value' trailing",
      ]) {
        expect(yield* Effect.flip(dotenv_names(value))).toHaveProperty("_tag", "Invalid");
      }
    }),
  ));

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
      expect(types).toContain('"metadata": { readonly "retry": number; readonly "token": string }');
      expect(types).not.toContain("private");
      expect(
        yield* Effect.flip(dotenv("NODE_OPTIONS=debug", "Cloud", "Development")),
      ).toMatchObject({ _tag: "Invalid" });
    }),
  ));
