import { Effect } from "effect";
import { expect, it } from "vitest";
import { fields, Login, Passkey } from "../src/model.ts";
import { report } from "../src/report.ts";
import { new_entry } from "../src/items.ts";

it("matches accounts across vaults, ignores trash and never includes passwords in report data", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const password = "🎇".repeat(14);
      const login = (username: string, website: string, value = password) =>
        new_entry(
          fields(
            username,
            Login.make({
              username,
              website,
              password: value,
              otp: null,
            }),
          ),
          1,
        );
      const primary = yield* login("alice", "https://app.example.com/profile");
      const different_site = yield* login("alice", "https://example.com/");
      const different_user = yield* login("bob", "https://app.example.com", password + "!");
      const key = yield* new_entry(
        fields(
          "Workspace",
          Passkey.make({
            username: "alice",
            rp: "app.example.com",
            handle: "key",
            credential: "credential",
            private_key: "private",
          }),
        ),
        2,
      );
      const vaults = (trashed: number | null) => [
        { id: "one", vault: { name: "Personal", entries: [primary, different_user] } },
        {
          id: "two",
          vault: {
            name: "Work",
            entries: [
              { ...key, trashed },
              { ...different_site, trashed },
            ],
          },
        },
      ];
      const live = report(vaults(null));
      expect(live.repeated.map((x) => x.vault)).toEqual(["one", "two"]);
      expect(live.short.map((x) => x.id)).toEqual([primary.id, different_site.id]);
      expect(live.factors.map((x) => x.id)).toEqual([different_user.id, different_site.id]);
      expect(JSON.stringify(live)).not.toContain(password);
      expect(JSON.stringify(live)).not.toContain("private");
      const removed = report(vaults(3));
      expect(removed.repeated).toHaveLength(0);
      expect(removed.factors.map((x) => x.id)).toEqual([primary.id, different_user.id]);
    }),
  ));
