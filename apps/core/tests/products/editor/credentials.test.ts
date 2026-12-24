import { describe, expect, it } from "vitest";
import { Schema } from "effect";
import { Key } from "../../../src/contracts/editor/credentials.ts";
import { api, bearer, enroll_machine, machine_headers, setup_rig, signup, type TestRig, type Account } from "../../helpers/http.ts";
import { base64url_encode } from "../../../src/crypto.ts";
import type { Db } from "../../../src/db.ts";
import current from "../../../src/db/queries/editor/credentials/read.sql";
import substitute from "./substitute.sql";

const prefix = "/v1/editor/credentials/";
const primary = { engine: "codex", seat: "primary" };
const backup = { engine: "claude", seat: "89ac34de31bc" };
const encode = (value: string) => base64url_encode(new TextEncoder().encode("\0".repeat(28) + value));

const computer = async (rig: TestRig, owner: Account, label: string) => {
  const { machine_id, keys } = await enroll_machine(rig, owner, label);
  const request = async (operation: string, input: unknown) => {
    const path = prefix + operation;
    const raw_body = JSON.stringify(input);
    const headers = await machine_headers(machine_id, keys, "POST", path, raw_body);
    return api(rig.app, "POST", path, { headers, raw_body });
  };
  const list = () => request("list", { version: 1 });
  const key = () => request("key", { version: 1 });
  const read = (revision: number, slot = primary) => request("read", { ...slot, revision });
  const write = (previous: number, credential: string | null, slot = primary) =>
    request("write", { ...slot, previous, credential });
  const renew = (revision: number, slot = primary) => request("renew", { ...slot, revision });
  const revoke = () => api(rig.app, "POST", "/v1/machines/" + machine_id + "/revoke", { headers: bearer(owner.token) });
  return { list, key, read, write, renew, request, revoke };
};

describe("background engine credentials", () => {
  it("restores a login on the first request from a replacement computer with no Passwords profile or surviving peer", async () => {
    const rig = await setup_rig();
    const owner = await signup(rig, "owner@example.org");
    const first = await computer(rig, owner, "original");
    expect((await first.list()).json).toEqual({ account_id: owner.account_id, entries: [] });
    const secret = encode("synthetic managed engine login");
    const other = encode("second subscription");
    expect((await first.write(0, secret)).json).toEqual({ revision: 1 });
    expect((await first.write(0, other, backup)).status).toBe(200);
    const unlocked = await first.key();
    expect(unlocked.status).toBe(200);
    expect(unlocked.headers.get("cache-control")).toBe("no-store");
    expect((await first.revoke()).status).toBe(200);
    const replacement = await computer(rig, owner, "mini");
    expect((await first.key()).status).toBe(401);
    expect((await replacement.key()).json).toEqual(unlocked.json);
    const index = await replacement.list();
    expect(index.json).toEqual({
      account_id: owner.account_id,
      entries: [backup, primary].map((slot) => ({ ...slot, revision: 1, available: true })),
    });
    const result = await replacement.read(1);
    expect(result.json).toEqual({ credential: secret });
    expect(result.headers.get("cache-control")).toBe("no-store");
    expect((await replacement.read(1, backup)).json).toEqual({ credential: other });
    expect((await first.read(1)).status).toBe(401);
    expect((await first.write(1, null)).status).toBe(401);
    await rig.db.close();
  });

  it("requires fresh machine proof and rejects other accounts, forged ownership, paths and oversized or non-canonical data", async () => {
    const rig = await setup_rig();
    const alice = await signup(rig, "alice@example.org");
    const bob = await signup(rig, "bob@example.org");
    const desktop = await computer(rig, alice, "home");
    const other = await computer(rig, bob, "other");
    const alice_key = await desktop.key();
    const bob_key = await other.key();
    expect(alice_key.status).toBe(200);
    expect(bob_key.status).toBe(200);
    const decode_key = Schema.decodeUnknownSync(Key);
    expect(decode_key(alice_key.json).key).not.toBe(decode_key(bob_key.json).key);
    const secret = encode("alice's login");
    const input = { ...primary, previous: 0, credential: secret };
    expect((await desktop.write(0, secret)).status).toBe(200);
    expect((await other.list()).json).toEqual({ account_id: bob.account_id, entries: [] });
    expect((await other.read(1)).status).toBe(409);
    expect((await other.write(1, null)).status).toBe(409);
    expect((await other.request("write", { ...input, account_id: alice.account_id })).status).toBe(400);
    const browser = await api(rig.app, "POST", prefix + "read", {
      headers: bearer(alice.token), body: { ...primary, revision: 1 },
    });
    expect(browser.status).toBe(401);
    for (const bad of [
      { seat: "../outside" }, { engine: "unknown" }, { ...backup, engine: "opencode" },
      { path: "auth.json" }, { credential: encode("") },
      { credential: "a".repeat(39) }, { credential: "a".repeat(349527) },
    ]) {
      const refused = await desktop.request("write", { ...input, ...bad });
      expect(refused.status).toBe(400);
      expect(refused.text).not.toContain(secret);
    }
    expect((await desktop.read(1)).json).toEqual({ credential: secret });
    await rig.db.close();
  });

  it("blocks the key and data while the owner is disabled and restores access after sign-in", async () => {
    const rig = await setup_rig();
    const email = "disabled@example.org";
    const owner = await signup(rig, email);
    const desktop = await computer(rig, owner, "home");
    const credential = encode("saved before disable");
    expect((await desktop.write(0, credential)).status).toBe(200);
    const disabled = await api(rig.app, "POST", "/v1/account/disable", {
      headers: { cookie: owner.cookie, origin: "http://localhost" }, body: {},
    });
    expect(disabled.status).toBe(200);
    expect((await desktop.key()).status).toBe(401);
    expect((await desktop.list()).status).toBe(401);
    expect((await desktop.read(1)).status).toBe(401);
    expect((await desktop.write(1, null)).status).toBe(401);
    await signup(rig, email);
    expect((await desktop.key()).status).toBe(200);
    expect((await desktop.read(1)).json).toEqual({ credential });
    await rig.db.close();
  });

  it("advances exactly one revision per change and keeps outdated clients from undoing a sign-out", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "revision@example.org");
    const desktop = await computer(rig, account, "desktop");
    const mini = await computer(rig, account, "mini");
    const slot = { engine: "opencode", seat: "primary" };
    const first = encode("first");
    const next = encode("next");
    expect((await desktop.write(2, next, slot)).status).toBe(409);
    expect((await desktop.write(0, first, slot)).json).toEqual({ revision: 1 });
    expect((await mini.write(0, next, slot)).status).toBe(409);
    expect((await mini.write(1, next, slot)).json).toEqual({ revision: 2 });
    expect((await desktop.read(1, slot)).status).toBe(409);
    expect((await desktop.write(1, null, slot)).status).toBe(409);
    expect((await desktop.read(2, slot)).json).toEqual({ credential: next });
    expect((await mini.write(2, null, slot)).json).toEqual({ revision: 3 });
    expect((await desktop.read(3, slot)).status).toBe(409);
    expect((await desktop.write(2, first, slot)).status).toBe(409);
    expect((await desktop.list()).json).toEqual({
      account_id: account.account_id, entries: [{ ...slot, revision: 3, available: false }],
    });
    expect((await desktop.write(3, next, slot)).json).toEqual({ revision: 4 });
    expect((await mini.read(4, slot)).json).toEqual({ credential: next });
    await rig.db.close();
  });

  it("stores encrypted bytes and rejects substitutions between engines and accounts", async () => {
    const rig = await setup_rig();
    const db = rig.db as unknown as Db;
    const alice = await signup(rig, "cipher@example.org");
    const bob = await signup(rig, "different@example.org");
    const first = await computer(rig, alice, "first");
    const second = await computer(rig, bob, "second");
    const value = "synthetic-secret-that-must-not-be-stored-in-plaintext";
    const credential = encode(value);
    expect((await first.write(0, credential)).status).toBe(200);
    expect((await first.write(0, credential, { engine: "antigravity", seat: "primary" })).status).toBe(200);
    expect((await second.write(0, credential)).status).toBe(200);
    const stored = await current.run(db, { ...primary, account_id: alice.account_id, revision: 1 });
    const bytes = new TextDecoder().decode(new Uint8Array(stored!.ciphertext!));
    expect(bytes).not.toContain(value);
    expect(bytes).not.toContain(credential);
    for (const [source, engine] of [[alice.account_id, "antigravity"], [bob.account_id, "codex"]] as const) {
      await substitute.run(db, { source, engine, target: alice.account_id });
      const refused = await first.read(1);
      expect(refused.status).toBe(500);
      expect(refused.text).not.toContain(value);
      expect(refused.text).not.toContain(credential);
    }
    expect((await second.read(1)).json).toEqual({ credential });
    await rig.db.close();
  });

  it("lets one computer at a time renew a login until it saves the result or its reservation lapses", async () => {
    const rig = await setup_rig();
    const owner = await signup(rig, "renewal@example.org");
    const desktop = await computer(rig, owner, "desktop");
    const mini = await computer(rig, owner, "mini");
    const granted = { granted: true };
    const refused = { granted: false };
    expect((await desktop.renew(1)).json).toEqual(refused);
    expect((await desktop.write(0, encode("first"))).json).toEqual({ revision: 1 });
    expect((await desktop.renew(1)).json).toEqual(granted);
    expect((await mini.renew(1)).json).toEqual(refused);
    expect((await desktop.renew(1)).json).toEqual(granted);
    rig.set_now(rig.now() + 119_000);
    expect((await mini.renew(1)).json).toEqual(refused);
    rig.set_now(rig.now() + 1_000);
    expect((await mini.renew(1)).json).toEqual(granted);
    expect((await desktop.renew(1)).json).toEqual(refused);
    expect((await mini.write(1, encode("renewed"))).json).toEqual({ revision: 2 });
    expect((await desktop.renew(1)).json).toEqual(refused);
    expect((await desktop.renew(2)).json).toEqual(granted);
    expect((await mini.renew(2, backup)).json).toEqual(refused);
    expect((await desktop.write(2, null)).json).toEqual({ revision: 3 });
    expect((await mini.renew(3)).json).toEqual(refused);
    expect((await mini.request("renew", { ...primary, revision: 3, machine_id: "other" })).status).toBe(400);
    expect((await desktop.revoke()).status).toBe(200);
    expect((await desktop.renew(3)).status).toBe(401);
    await rig.db.close();
  });
});
