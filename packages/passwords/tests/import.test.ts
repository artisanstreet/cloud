import { expect, it } from "vitest";
import { zipSync as zip } from "fflate";
import { Effect } from "effect";
import { import_items } from "../src/import.ts";
const bytes = (text: string) => new TextEncoder().encode(text);

it("preserves quoted, multiline CSV, protects invalid origins and reports duplicates", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const row =
        'Example,https://example.org,alice,"abc,123","line one\nline two",JBSWY3DPEHPK3PXP';
      const result = yield* import_items(
        bytes(
          [
            "Title,URL,Username,Password,Notes,OTPAuth",
            row,
            row,
            "HTTP,http://example.org,alice,abc,,",
          ].join("\r\n"),
        ),
      );
      expect(result.duplicates).toBe(1);
      expect(result.added[0]).toMatchObject({
        notes: "line one\nline two",
        content: { password: "abc,123", otp: { seed: "JBSWY3DPEHPK3PXP" } },
      });
      expect(result.added[1]).toMatchObject({
        notes: "http://example.org",
        content: { website: "" },
      });
    }),
  ));

it("converts 1PUX login fields and Bitwarden data without touching the network", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const item = {
        overview: { title: "Mail", url: "https://example.net/" },
        details: { loginFields: [{ designation: "username", value: "alice" }], password: "secret" },
      };
      const archive = zip({
        "export.data": bytes(JSON.stringify({ accounts: [{ vaults: [{ items: [item] }] }] })),
      });
      const from_zip = yield* import_items(archive);
      const bitwarden = yield* import_items(
        bytes(
          JSON.stringify({
            encrypted: false,
            items: [
              {
                name: "Mail",
                login: {
                  username: "alice",
                  password: "secret",
                  uris: [{ uri: "https://example.net/" }],
                },
              },
            ],
          }),
        ),
      );
      expect(from_zip.added[0]?.content).toMatchObject({
        _tag: "Login",
        username: "alice",
        password: "secret",
      });
      expect(bitwarden.added).toEqual(from_zip.added);
      expect(yield* Effect.flip(import_items(bytes('{"encrypted":true}')))).toMatchObject({
        _tag: "Invalid",
      });
    }),
  ));
