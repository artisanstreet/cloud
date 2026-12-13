import { describe, expect, it } from "vitest";
import { Effect } from "effect-next";
import { Crypto, create_vault, change_access, revise, open_vault } from "@artisanstreet/passwords";
import {
  deletion_message,
  digest,
  enrollment,
  request_id,
} from "@artisanstreet/passwords/protocol";
import { api, bearer, setup_rig, signup, type TestRig } from "../../helpers/http.ts";

const enroll = (rig: TestRig, name: string) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const account = yield* Effect.promise(() => signup(rig, name + "@example.org"));
      const user = yield* Crypto.create_identity;
      const credential = yield* Crypto.token;
      const device = yield* Crypto.id;
      const label = name + "’s computer";
      const credential_hash = digest(credential);
      const signature = yield* Crypto.sign(
        user,
        "enroll",
        enrollment(account.account_id, device, label, credential_hash),
      );
      const body = { profile: user.profile, label, device, credential_hash, signature };
      const setup = yield* Effect.promise(() =>
        api(rig.app, "POST", "/v1/passwords/enroll", { headers: bearer(account.token), body }),
      );
      expect(setup.status, setup.text).toBe(200);
      const replay = yield* Effect.promise(() =>
        api(rig.app, "POST", "/v1/passwords/enroll", { headers: bearer(account.token), body }),
      );
      expect(replay.status).toBe(409);
      const headers = { authorization: "Passwords " + credential };
      const send = (path: string, body?: unknown) =>
        api(rig.app, body === undefined ? "GET" : "POST", "/v1/passwords/" + path, {
          headers,
          body,
        });
      return { account, user, send, device, body };
    }),
  );

describe("Passwords authority", () => {
  it("checks both account and identity proofs, scopes devices and rejects revoked credentials", async () => {
    const rig = await setup_rig();
    const alice = await enroll(rig, "alice");
    const bob = await enroll(rig, "bob");
    const account = await api(rig.app, "GET", "/v1/passwords/account", {
      headers: bearer(alice.account.token),
    });
    expect(account.json).toMatchObject({
      id: alice.account.account_id,
      profile_id: alice.user.profile.id,
    });
    const forged = await api(rig.app, "POST", "/v1/passwords/enroll", {
      headers: bearer(alice.account.token),
      body: bob.body,
    });
    expect(forged.status).toBe(403);
    expect(
      (await api(rig.app, "GET", "/v1/passwords/status", { headers: bearer(alice.account.token) }))
        .status,
    ).toBe(401);
    expect((await alice.send("status")).json).toMatchObject({
      device: alice.device,
      devices: [{ id: alice.device }],
      vaults: [],
    });
    expect((await bob.send("revoke", { id: alice.device })).status).toBe(404);
    expect((await alice.send("revoke", { id: alice.device })).status).toBe(200);
    expect((await alice.send("status")).status).toBe(401);
    await rig.db.close();
  });

  it("checks signatures, atomic grants and competing edits across real encrypted clients", async () => {
    const rig = await setup_rig();
    const alice = await enroll(rig, "alice");
    const bob = await enroll(rig, "bob");
    const carol = await enroll(rig, "carol");
    const first = await Effect.runPromise(create_vault(alice.user, "Private vault name", 1));
    const id = first.packet.access.vault;
    const write = (packet: typeof first.packet, previous: string | null) =>
      alice.send("write", { packet, previous });
    const initial = await write(first.packet, null);
    expect(initial.status, initial.text).toBe(200);
    expect((await write(first.packet, null)).status).toBe(200);
    expect((await bob.send("read", { id })).status).toBe(404);
    expect((await alice.send("profile", { id: bob.user.profile.id })).json).toEqual(
      bob.user.profile,
    );
    const shared = await Effect.runPromise(
      change_access(alice.user, first.packet, first.vault, {
        members: [
          ...first.packet.access.members,
          { profile: bob.user.profile, role: "Editor" },
          { profile: carol.user.profile, role: "Viewer" },
        ],
        policy: first.packet.access.policy,
      }),
    );
    const published = await write(shared.packet, digest(first.packet.signature));
    expect(published.status, published.text).toBe(200);
    const read = await bob.send("read", { id });
    expect(read.status, read.text.slice(0, 200)).toBe(200);
    expect(read.text).not.toContain(first.vault.name);
    const opened = await Effect.runPromise(open_vault(bob.user, read.json));
    expect(opened.vault.name).toBe(first.vault.name);
    const stamp = digest(shared.packet.signature);
    const edited = await Effect.runPromise(
      revise(bob.user, opened.packet, { ...opened.vault, name: "Work" }),
    );
    expect((await carol.send("write", { packet: edited.packet, previous: stamp })).status).toBe(
      403,
    );
    expect(
      (
        await bob.send("write", {
          packet: { ...edited.packet, ciphertext: first.packet.ciphertext },
          previous: stamp,
        })
      ).status,
    ).toBe(403);
    expect((await bob.send("write", { packet: edited.packet, previous: stamp })).status).toBe(200);
    const concurrent = await Effect.runPromise(revise(alice.user, shared.packet, first.vault));
    expect((await write(concurrent.packet, stamp)).status).toBe(409);
    const latest = digest(edited.packet.signature);
    const proof = async (actor: typeof alice, packet: typeof first.packet) => {
      const target = { id, stamp: digest(packet.signature), revision: packet.revision };
      const signature = await Effect.runPromise(
        Crypto.sign(actor.user, "delete", deletion_message(actor.user.profile.id, target)),
      );
      return { ...target, signature };
    };
    const unauthorized = await proof(carol, edited.packet);
    expect((await carol.send("remove", unauthorized)).status).toBe(409);
    expect((await alice.send("remove", unauthorized)).status).toBe(403);
    const unknown = await Effect.runPromise(Crypto.create_identity);
    const missing = await Effect.runPromise(
      change_access(alice.user, edited.packet, edited.vault, {
        ...first.packet.access,
        members: [...first.packet.access.members, { role: "Viewer", profile: unknown.profile }],
      }),
    );
    expect((await write(missing.packet, latest)).status).toBe(409);
    expect((await carol.send("read", { id })).status).toBe(200);
    const private_again = await Effect.runPromise(
      change_access(alice.user, edited.packet, edited.vault, first.packet.access),
    );
    expect((await write(private_again.packet, latest)).status).toBe(200);
    expect((await bob.send("read", { id })).status).toBe(404);
    expect((await carol.send("status")).json).toMatchObject({ vaults: [] });
    expect((await alice.send("remove", await proof(alice, edited.packet))).status).toBe(409);
    const signed = await proof(alice, private_again.packet);
    expect((await alice.send("remove", { ...signed, revision: signed.revision + 1 })).status).toBe(
      403,
    );
    expect((await alice.send("remove", signed)).status).toBe(200);
    expect((await alice.send("deletion", { id })).json).toEqual({ proof: signed });
    expect((await carol.send("deletion", { id })).json).toEqual({ proof: null });
    expect((await write(first.packet, null)).status).toBe(409);
    expect((await alice.send("read", { id })).status).toBe(404);
    await rig.db.close();
  });

  it("binds one-time exchanges to the requesting device and enforces denial, replay and expiration", async () => {
    const rig = await setup_rig();
    const alice = await enroll(rig, "alice");
    const { recipient } = await Effect.runPromise(Crypto.new_exchange);
    const start = async () => {
      const credential = await Effect.runPromise(Crypto.token);
      const credential_hash = digest(credential);
      const intent = "New browser";
      const id = request_id(recipient, credential_hash, intent);
      const body = { id, recipient, credential_hash, intent };
      const create = await api(rig.app, "POST", "/v1/passwords/exchange", { body });
      expect(create.status, create.text).toBe(200);
      const poll = (key = credential) =>
        api(rig.app, "POST", "/v1/passwords/poll", { body: { id, credential: key } });
      return { body, id, poll, credential };
    };
    const request = await start();
    expect((await request.poll()).json).toEqual({ response: null, revoked: false });
    expect((await request.poll(await Effect.runPromise(Crypto.token))).status).toBe(410);
    expect((await alice.send("request", { id: request.id })).json).toEqual(request.body);
    const box = await Effect.runPromise(Crypto.wrap(recipient, request.id, new Uint8Array(32)));
    const device = { id: crypto.randomUUID(), label: "Extension" };
    const approve = () => alice.send("decide", { id: request.id, device, response: box });
    expect((await approve()).status).toBe(200);
    expect((await approve()).status).toBe(410);
    expect((await request.poll()).json).toEqual({ response: box, revoked: false });
    expect((await request.poll()).status).toBe(410);
    const linked = await api(rig.app, "GET", "/v1/passwords/status", {
      headers: { authorization: "Passwords " + request.credential },
    });
    expect(linked.json).toMatchObject({ device: device.id, profile_id: alice.user.profile.id });
    const denied = await start();
    expect(
      (await alice.send("decide", { id: denied.id, device: null, response: null })).status,
    ).toBe(200);
    expect((await denied.poll()).json).toEqual({ response: null, revoked: true });
    const expired = await start();
    rig.set_now(rig.now() + 301000);
    expect((await expired.poll()).status).toBe(410);
    expect((await alice.send("request", { id: expired.id })).status).toBe(410);
    await rig.db.close();
  });
});
