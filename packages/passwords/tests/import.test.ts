import { expect, it } from "vitest";
import { zipSync as zip } from "fflate";
import { Effect } from "effect";
import { export_vault, import_items, review_import } from "../src/import.ts";
import { create_identity } from "../src/crypto.ts";
import { create_vault } from "../src/envelope.ts";
import { change_vault, Change } from "../src/items.ts";
import { dotenv } from "../src/project.ts";
import { fields, Login, type Vault } from "../src/model.ts";

const bytes = (text: string) => new TextEncoder().encode(text);

it("exports history without grant details or phone references and prevents automatic access on import", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const owner = "a".repeat(43);
      const id = crypto.randomUUID();
      const login = Login.make({
        website: "https://example.org",
        username: "alice",
        password: "new",
        otp: null,
        authenticator: { owner, id: crypto.randomUUID(), digits: 6, period: 30 },
      });
      const item = {
        ...fields("Workspace", login),
        policy: { credentials: "Always", factors: "Never" } as const,
        attachments: [{ name: "notes", data: "YWJj" }],
      };
      const vault: Vault = {
        name: "Personal",
        entries: [
          {
            id,
            fields: item,
            created: 1,
            updated: 2,
            trashed: null,
            favorite: true,
            history: [{ at: 1, fields: { ...item, content: { ...login, password: "old" } } }],
          },
        ],
        activity: [{ at: 1, actor: owner, subject: "private activity", action: "Edited" }],
        grants: [
          {
            id: owner,
            recipient: "x".repeat(2091),
            project: "Web",
            environment: "Local",
            agent: "sensitive grant",
            thread: "work",
            issued: 1,
            expires: 1000,
            entries: [{ id, variable: "API_KEY" }],
          },
        ],
        browsers: [
          {
            id: owner,
            actor: owner,
            device: crypto.randomUUID(),
            agent: "sensitive agent",
            thread: "work",
            site: login.website,
            entry: id,
            credentials: true,
            factors: false,
            expires: 1000,
          },
        ],
      };
      const data = export_vault(vault);
      expect(data).not.toContain(owner);
      expect(data).not.toContain("authenticator");
      expect(data).not.toContain("sensitive");
      expect(data).not.toContain("private activity");
      expect(data).toContain('"old"');
      const result = yield* import_items(bytes(data));
      expect(result.added).toHaveLength(1);
      expect(result.added[0]).toMatchObject({
        policy: { credentials: "Ask", factors: "Never" },
        content: { username: "alice", password: "new" },
        attachments: item.attachments,
      });
      expect((yield* import_items(bytes(data), [item])).duplicates).toBe(1);
      const legacy = JSON.stringify({ format: "artisan-passwords-export-v1", vault });
      expect(yield* import_items(bytes(legacy))).toEqual(result);
    }),
  ));

it("rotates selected environment values in one revision and refuses stale imports", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const user = yield* create_identity;
      const { vault, packet } = yield* create_vault(user, "Development", 1);
      const [token, region] = yield* dotenv("TOKEN=original\nREGION=eu", "Web", "Local");
      const staging = yield* dotenv("TOKEN=test", "Web", "Staging");
      const previous = {
        ...token!,
        title: "Service",
        notes: "Keep me",
        tags: ["api"],
        attachments: [{ name: "issuer.txt", data: "aWQ=" }],
        policy: { credentials: "Never", factors: "Ask" } as const,
      };
      const initial = yield* change_vault(
        vault,
        packet.access,
        user.profile.id,
        2,
        Change.Add({ fields: [previous, region!, ...staging] }),
      );
      const parsed = {
        added: yield* dotenv('TOKEN={"key":"updated"}\nQUEUE=web\nREGION=eu', "Web", "Local"),
        duplicates: 0,
        skipped: 0,
      };
      const review = review_import(initial.entries, parsed);
      expect(review.duplicates).toBe(1);
      expect(review.added.map((f) => f.title)).toEqual(["QUEUE"]);
      expect(review.rotations.map((item) => item.id)).toEqual([initial.entries[0]!.id]);
      const change = Change.Import({ added: review.added, rotations: review.rotations });
      const next = yield* change_vault(initial, packet.access, user.profile.id, 3, change);
      expect(next.entries).toHaveLength(4);
      expect(next.entries[0]).toEqual({
        ...initial.entries[0],
        updated: 3,
        fields: {
          ...previous,
          content: { ...previous.content, format: "json", value: '{"key":"updated"}' },
        },
        history: [{ at: 2, fields: previous }],
      });
      expect(next.entries.slice(1, 3)).toEqual(initial.entries.slice(1));
      expect(next.activity).toHaveLength(initial.activity.length + 1);
      expect(review_import(next.entries, parsed)).toEqual({
        added: [],
        rotations: [],
        duplicates: 3,
        skipped: 0,
      });
      const concurrent = yield* change_vault(
        initial,
        packet.access,
        user.profile.id,
        3,
        Change.Edit({
          id: initial.entries[0]!.id,
          fields: (yield* dotenv("TOKEN=rotated", "Web", "Local"))[0]!,
        }),
      );
      expect(
        yield* Effect.flip(change_vault(concurrent, packet.access, user.profile.id, 4, change)),
      ).toHaveProperty("_tag", "Invalid");
      expect(concurrent.entries).toHaveLength(3);
    }),
  ));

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
