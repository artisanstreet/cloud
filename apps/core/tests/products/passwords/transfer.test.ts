import { Effect } from "effect-next";
import { expect, it } from "vitest";
import { Change, Crypto, Login, Note, fields } from "@artisanstreet/passwords";
import { api } from "@artisanstreet/passwords/api";
import {
  add_vault,
  edit,
  find_vault,
  initial_session,
  sync,
} from "@artisanstreet/passwords/session";
import { transfer } from "@artisanstreet/passwords/transfer";
import { setup_rig, signup } from "../../helpers/http.ts";

it("rolls back both revisions on a late conflict and gives recipients only the current item", async () => {
  const rig = await setup_rig();
  const connect = (token: string) =>
    api("https://api.example.net", (url, init) => {
      const request = new Request(url, init);
      if (init.credentials === "include") request.headers.set("authorization", "Bearer " + token);
      return rig.app.fetch(request);
    });
  const owner = connect((await signup(rig, "owner-transfer@example.net")).token);
  const viewer = connect((await signup(rig, "reader-transfer@example.net")).token);
  await Effect.runPromise(
    Effect.gen(function* () {
      const user = yield* Crypto.create_identity;
      const recipient = yield* Crypto.create_identity;
      const primary = yield* owner.enroll(user, yield* owner.account, "Browser");
      const reader = yield* viewer.enroll(recipient, yield* viewer.account, "Reader");
      const lock = yield* Crypto.lock(user, "owner test passphrase");
      const guest = initial_session(
        recipient,
        yield* Crypto.lock(recipient, "recipient test passphrase"),
        reader,
      );
      const local = yield* add_vault(initial_session(user, lock, primary), "One", 1);
      const two = yield* add_vault(local, "Two", 2);
      const [source, target] = two.vaults.map((v) => v.packet.access.vault).sort();
      const login = (password: string) =>
        fields(
          "Workspace",
          Login.make({
            password,
            website: "https://example.org",
            username: "reader",
            otp: null,
          }),
        );
      const added = yield* edit(
        two,
        source!,
        Change.Add({
          fields: [login("private-old-value"), fields("Notes", Note.make({}), "copy this")],
        }),
        3,
      );
      const [first, other] = find_vault(added, source!)!.vault.entries;
      const id = first!.id;
      const changed = yield* edit(
        added,
        source!,
        Change.Edit({
          id,
          fields: {
            ...login("shared-current-value"),
            attachments: [{ name: "file.txt", data: "SGk=" }],
            policy: { credentials: "Always", factors: "Never" },
          },
        }),
        4,
      );
      const starred = yield* edit(changed, source!, Change.Favorite({ id }), 5);
      const shared = yield* edit(
        starred,
        target!,
        Change.Audit({ action: "Share", subject: "Reader" }),
        6,
        {
          members: [
            { profile: user.profile, role: "Owner" },
            { profile: recipient.profile, role: "Viewer" },
          ],
          policy: { credentials: "Always", factors: "Always" },
        },
      );
      const published = yield* sync(shared, owner);
      const stale = yield* edit(published, target!, Change.Rename({ name: "Updated" }), 7);
      yield* sync(stale, owner);
      expect(
        yield* Effect.flip(transfer(published, owner, source!, id, target!, "move", 8)),
      ).toHaveProperty("_tag", "Conflict");
      const current = yield* sync(published, owner);
      expect(find_vault(current, source!)!.vault.entries[0]!.trashed).toBeNull();
      expect(find_vault(current, target!)!.vault.entries).toHaveLength(0);
      const copied = yield* transfer(current, owner, source!, other!.id, target!, "copy", 9);
      expect(find_vault(copied.session, source!)!.vault.entries[1]!.trashed).toBeNull();
      const moved = yield* transfer(copied.session, owner, source!, id, target!, "move", 10);
      expect(find_vault(moved.session, source!)!.vault.entries[0]!).toMatchObject({
        trashed: 10,
        history: [{ fields: { content: { password: "private-old-value" } } }],
      });
      const remote = yield* sync(guest, viewer);
      expect(remote.vaults).toHaveLength(1);
      const contents = remote.vaults[0]!.vault;
      expect(JSON.stringify(contents)).not.toContain("private-old-value");
      expect(contents.entries).toHaveLength(2);
      expect(contents.entries[1]).toMatchObject({
        id: moved.entry,
        favorite: true,
        history: [],
        fields: {
          content: { password: "shared-current-value" },
          policy: { credentials: "Ask", factors: "Never" },
          attachments: [{ name: "file.txt", data: "SGk=" }],
        },
      });
      expect(moved.entry).not.toBe(id);
      const accepted = {
        ...remote,
        preferences: { ...remote.preferences, accepted: [{ id: target!, owner: user.profile.id }] },
      };
      const private_vault = yield* add_vault(accepted, "Personal", 11);
      expect(
        yield* Effect.flip(
          transfer(
            private_vault,
            viewer,
            target!,
            moved.entry,
            private_vault.vaults[1]!.packet.access.vault,
            "move",
            12,
          ),
        ),
      ).toHaveProperty("_tag", "Denied");
    }),
  );
  await rig.db.close();
});
