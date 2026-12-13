import { Effect } from "effect-next";
import { expect, it } from "vitest";
import { api } from "@artisanstreet/passwords/api";
import { Change, Note, fields, Crypto } from "@artisanstreet/passwords";
import {
  approve_device,
  pair,
  lookup,
  receive,
  finish_pair,
} from "@artisanstreet/passwords/exchange";
import {
  add_vault,
  backup,
  disconnect,
  remove_vault,
  sync,
  snapshot,
  restore,
  initial_session,
  edit,
} from "@artisanstreet/passwords/session";
import { setup_rig, signup } from "../../helpers/http.ts";

it("enrolls an identity, pairs a browser, syncs offline changes and preserves concurrent copies", async () => {
  const rig = await setup_rig();
  const account = await signup(rig, "owner@example.net");
  const client = api("https://api.example.net", (url, init) => {
    const request = new Request(url, init);
    if (init.credentials === "include")
      request.headers.set("authorization", "Bearer " + account.token);
    return rig.app.fetch(request);
  });
  await Effect.runPromise(
    Effect.gen(function* () {
      const profile = yield* client.account;
      const user = yield* Crypto.create_identity;
      const connection = yield* client.enroll(user, profile, "Personal");
      const lock = yield* Crypto.lock(user, "my test passphrase");
      const original = yield* add_vault(initial_session(user, lock, connection), "Personal", 1);
      const first = yield* sync(original, client);
      const stored = yield* snapshot(first);
      const recovered_backup = yield* restore(user, yield* backup(first));
      expect(recovered_backup.preferences.connection).toBeNull();
      expect(recovered_backup.vaults).toEqual(first.vaults);
      const raw = JSON.stringify(stored);
      for (const secret of [connection.credential, "Personal", Crypto.recovery_code(user)])
        expect(raw).not.toContain(secret);
      const restored = yield* restore(user, stored);
      expect(yield* Effect.flip(restore(user, { ...stored, vaults: [] }))).toMatchObject({
        _tag: "Integrity",
      });
      const pending = yield* pair(client, "Chrome");
      const review = yield* lookup(client, connection, pending.exchange.id);
      expect(review.intent).toMatchObject({ _tag: "Device", label: "Chrome" });
      yield* approve_device(client, connection, user, review);
      const response = yield* receive(client, pending);
      const linked = yield* finish_pair(client, pending, response!);
      expect(linked.user.profile.id).toBe(user.profile.id);
      const other = yield* sync(initial_session(linked.user, lock, linked.connection), client);
      const id = other.vaults[0]!.packet.access.vault;
      const note = (title: string) =>
        Change.Add({ fields: [fields(title, Note.make({}), "Local private text")] });
      const offline = yield* edit(restored, id, note("local"), 2);
      const competing = yield* edit(other, id, note("remote"), 3);
      yield* sync(competing, client);
      expect(yield* Effect.flip(sync(offline, client))).toMatchObject({ _tag: "Conflict" });
      const both = yield* sync(offline, client, true);
      expect(both.vaults.map((vault) => vault.vault.entries[0]?.fields.title).sort()).toEqual([
        "local",
        "remote",
      ]);
      yield* sync(both, client);
      expect((yield* sync(other, client)).vaults).toHaveLength(2);
      const present = yield* sync(other, client);
      const missing = {
        ...client,
        status: () => Effect.succeed({ ...present.status!, vaults: [] }),
      };
      expect(yield* Effect.flip(sync(present, missing))).toMatchObject({ _tag: "Integrity" });
      const owner = yield* sync(both, client);
      const deleted = yield* remove_vault(owner, client, id);
      const proof = yield* client.deletion(connection, id);
      expect(deleted.vaults).toHaveLength(1);
      const invalid = {
        ...client,
        deletion: () =>
          Effect.succeed({ proof: { ...proof.proof!, revision: proof.proof!.revision + 1 } }),
      };
      expect(yield* Effect.flip(sync(present, invalid))).toMatchObject({ _tag: "Integrity" });
      expect((yield* sync(present, client)).vaults.map((v) => v.packet.access.vault)).toEqual(
        deleted.vaults.map((v) => v.packet.access.vault),
      );
      expect(yield* Effect.flip(sync(offline, client))).toMatchObject({ _tag: "Conflict" });
      const recovered = yield* sync(offline, client, true);
      expect(
        recovered.vaults.some(
          (v) =>
            v.base === null &&
            v.packet.access.vault !== id &&
            v.vault.entries[0]?.fields.title === "local",
        ),
      ).toBe(true);
      yield* client.revoke(connection, linked.connection.device);
      const updated = yield* edit(other, id, note("Kept through revocation"), 4);
      expect(yield* Effect.flip(sync(updated, client))).toMatchObject({ _tag: "Disconnected" });
      const local = yield* restore(linked.user, yield* snapshot(disconnect(updated)));
      expect(local.preferences.connection).toBeNull();
      expect(local.vaults[0]!.vault.entries[0]!.fields.title).toBe("Kept through revocation");
      expect(local.vaults[0]!.base).toEqual(other.vaults[0]!.base);
      expect(yield* Effect.flip(sync(local, client))).toMatchObject({ _tag: "Denied" });
    }),
  );
  await rig.db.close();
});
