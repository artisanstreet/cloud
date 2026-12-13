import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { create_identity } from "../src/crypto.ts";
import { create_vault } from "../src/envelope.ts";
import { Change, change_vault, matching, search, website } from "../src/items.ts";
import { Login, fields, Secret, permission, type Vault } from "../src/model.ts";

const item = fields(
  "Work",
  Login.make({
    username: "alice",
    website: "https://example.com/login",
    password: "notsearchable",
    otp: null,
  }),
);
describe("item lifecycle", () => {
  it("restricts filling to exact secure origins, keeps secrets out of search and retains history through trash", () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const user = yield* create_identity;
        const { vault, packet } = yield* create_vault(user, "Accounts", 1);
        const apply = (v: Vault, change: Change) =>
          change_vault(v, packet.access, user.profile.id, 2, change);
        const added = yield* apply(vault, Change.Add({ fields: [item] }));
        const id = added.entries[0]!.id;
        expect(search(added.entries, "alice example")).toHaveLength(1);
        expect(search(added.entries, "notsearchable")).toHaveLength(0);
        expect(website("example.com")).toBe("https://example.com/");
        expect(matching(added.entries, "https://example.com:443/account")).toHaveLength(1);
        for (const site of [
          "http://example.com",
          "https://example.com:8443",
          "https://example.com.evil.invalid",
          "https://user@example.com",
          "https://example.com@evil.invalid",
          "data:text/plain,example.com",
        ]) {
          expect(matching(added.entries, site)).toHaveLength(0);
        }
        const changed = yield* apply(
          added,
          Change.Edit({
            id,
            fields: { ...item, title: "New", policy: { credentials: "Never", factors: "Always" } },
          }),
        );
        const entry = changed.entries[0]!;
        expect(permission(packet.access.policy, entry, "credentials")).toBe("Never");
        expect(permission(packet.access.policy, entry, "factors")).toBe("Ask");
        expect(yield* Effect.flip(apply(changed, Change.Purge({ id })))).toMatchObject({
          _tag: "Invalid",
        });
        const trashed = yield* apply(changed, Change.Trash({ id }));
        expect(matching(trashed.entries, "https://example.com")).toHaveLength(0);
        const restored = yield* apply(trashed, Change.Restore({ id }));
        expect(restored.entries[0]?.history[0]?.fields).toEqual(item);
        expect((yield* apply(trashed, Change.Purge({ id }))).entries).toHaveLength(0);
      }),
    ));
  it("prevents ambiguous project variables even on restore", () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const user = yield* create_identity;
        const { vault, packet } = yield* create_vault(user, "Team", 1);
        const secret = fields(
          "TOKEN",
          Secret.make({
            project: "Web",
            environment: "Preview",
            variable: "TOKEN",
            value: "abc",
            format: "string",
          }),
        );
        const add = Change.Add({ fields: [secret] });
        const apply = (v: Vault, change: Change) =>
          change_vault(v, packet.access, user.profile.id, 2, change);
        const added = yield* apply(vault, add);
        const id = added.entries[0]!.id;
        expect(yield* Effect.flip(apply(added, add))).toMatchObject({ _tag: "Invalid" });
        const removed = yield* apply(added, Change.Trash({ id }));
        const replaced = yield* apply(removed, add);
        expect(yield* Effect.flip(apply(replaced, Change.Restore({ id })))).toMatchObject({
          _tag: "Invalid",
        });
      }),
    ));
});
