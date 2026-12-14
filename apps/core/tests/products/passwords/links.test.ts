import { Effect } from "effect-next";
import { expect, it } from "vitest";
import { api, link } from "@artisanstreet/passwords/api";
import { Crypto } from "@artisanstreet/passwords";
import { setup_rig, signup } from "../../helpers/http.ts";

it("binds browser approval to one device, signer, account, label, secret and timeout", async () => {
  const rig = await setup_rig();
  const account = await signup(rig, "device@example.net");
  const client = api("https://api.example.net", (url, init) => {
    const request = new Request(url, init);
    if (init.credentials === "include")
      request.headers.set("authorization", "Bearer " + account.token);
    return rig.app.fetch(request);
  });
  await Effect.runPromise(
    Effect.gen(function* () {
      const user = yield* Crypto.create_identity;
      const profile = yield* client.account;
      const pending = yield* link(user, "Android");
      expect((yield* client.approved(pending)).account).toBeNull();
      expect(yield* Effect.flip(client.connect(user, profile, pending))).toHaveProperty(
        "_tag",
        "Invalid",
      );
      yield* client.authorize(pending.request);
      expect(yield* Effect.flip(client.authorize(pending.request))).toHaveProperty(
        "_tag",
        "Conflict",
      );
      for (const change of [
        { verifier: yield* Crypto.token },
        { profile_id: yield* Crypto.token },
        { label: "iPhone" as const },
        { device: yield* Crypto.id },
        { credential_hash: yield* Crypto.token },
      ]) {
        expect(
          (yield* client.approved({ ...pending, proof: { ...pending.proof, ...change } })).account,
        ).toBeNull();
      }
      const { account: approved } = yield* client.approved(pending);
      expect(approved?.email).toBe(profile.email);
      const wrong = { ...profile, id: "not-the-approved-account" };
      expect(yield* Effect.flip(client.connect(user, wrong, pending))).toHaveProperty(
        "_tag",
        "Denied",
      );
      const conn = yield* client.connect(user, profile, pending);
      expect((yield* client.status(conn)).profile_id).toBe(user.profile.id);
      expect((yield* client.approved(pending)).account).toBeNull();
      expect(yield* Effect.flip(client.connect(user, profile, pending))).toHaveProperty(
        "_tag",
        "Invalid",
      );
      const other = yield* Crypto.create_identity;
      const replacement = yield* link(other, "iPhone");
      yield* client.authorize(replacement.request);
      expect(yield* Effect.flip(client.connect(other, profile, replacement))).toHaveProperty(
        "_tag",
        "Denied",
      );
      const stale = yield* link(user, "Chrome extension");
      yield* client.authorize(stale.request);
      rig.set_now(rig.now() + 300001);
      expect((yield* client.approved(stale)).account).toBeNull();
      expect(yield* Effect.flip(client.connect(user, profile, stale))).toHaveProperty(
        "_tag",
        "Invalid",
      );
    }),
  );
  await rig.db.close();
});
