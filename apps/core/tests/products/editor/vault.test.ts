import { describe, expect, it } from "vitest";
import { Effect, Redacted, Schema } from "effect-next";
import { Crypto } from "@artisanstreet/passwords";
import { api as passwords } from "@artisanstreet/passwords/api";
import { Vault } from "@artisanstreet/passwords/editor/model";
import { message, recovery, registration } from "@artisanstreet/passwords/editor/protocol";
import { available, change_access, grants, remove, reveal, revoke_recovery, save, synchronize } from "@artisanstreet/passwords/editor/vault";
import { api, bearer, enroll_machine, machine_headers, setup_rig, signup, type TestRig, type Account } from "../../helpers/http.ts";

const run = Effect.runPromise;
const computer = async (rig: TestRig, account: Account, label: string) => {
  const { machine_id, keys } = await enroll_machine(rig, account, label);
  const user = await run(Crypto.create_identity);
  const signature = await run(Crypto.sign(user, "editor-device", registration(account.account_id, machine_id, user.profile.id)));
  const body = { profile: user.profile, signature };
  const send = async (path: string, input: unknown) => {
    const raw_body = JSON.stringify(input);
    const headers = await machine_headers(machine_id, keys, "POST", path, raw_body);
    return api(rig.app, "POST", path, { headers, raw_body });
  };
  const sync = () => send("/v1/editor-vault/sync", body);
  const check = (stamp: string) => send("/v1/editor-vault/sync", { id: user.profile.id, stamp });
  const open = async () => {
    const result = await sync();
    expect(result.status, result.text).toBe(200);
    return Schema.decodeUnknownSync(Schema.Struct({ vault: Vault }))(result.json).vault;
  };
  const write = (packet: unknown) => send("/v1/editor-vault/write", packet);
  return { machine_id, user, body, sync, check, open, write, send };
};

const connect = async (rig: TestRig, account: Account) => {
  const client = passwords("http://localhost", (url, init) => {
    const headers = new Headers(init.headers);
    if (init.credentials === "include") headers.set("authorization", "Bearer " + account.token);
    return rig.app.fetch(new Request(url, { ...init, headers }));
  });
  const user = await run(Crypto.create_identity);
  const connection = await run(client.enroll(user, await run(client.account), "Passwords"));
  const open = () => run(synchronize(user, client, connection));
  return { user, client, connection, open };
};

describe("Artisan Editor vault", () => {
  it("keeps one vault through enrollment, Passwords activation, rotation, access changes and removal", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "editor@example.org");
    const desktop = await computer(rig, account, "desktop");
    const read = Schema.decodeUnknownSync(Schema.Struct({ vault: Vault, stamp: Schema.String }));
    const first = read((await desktop.sync()).json);
    const initial = first.vault;
    expect((await desktop.check(first.stamp)).json).toEqual({ unchanged: true });
    expect(initial.owner).toBeNull();
    const secret = { kind: "openai", secret: "synthetic-first-secret" } as const;
    const packet = await run(save(desktop.user, initial, secret));
    const saved = await desktop.write(packet);
    expect(saved.status, saved.text).toBe(200);
    expect((await desktop.write(packet)).status).toBe(200);
    const current = read((await desktop.check(first.stamp)).json);
    expect(current.vault.entries).toHaveLength(1);
    expect((await desktop.check(current.stamp)).json).toEqual({ unchanged: true });
    const mini = await computer(rig, account, "mini, Å:東京");
    const waiting = await mini.open();
    expect(waiting.id).toBe(initial.id);
    expect(read((await desktop.check(current.stamp)).json).vault.devices).toHaveLength(2);
    expect(JSON.stringify(waiting)).not.toContain(secret.secret);
    expect(available(mini.user, waiting.entries[0]!)).toBe(false);
    const [grant] = await run(grants(desktop.user, await desktop.open()));
    expect((await desktop.write(grant)).status).toBe(200);
    const local = await mini.open();
    expect(Redacted.value(await run(reveal(mini.user, local, "codex")))).toEqual(secret);
    const before = read((await mini.sync()).json);
    const passwords = await connect(rig, account);
    expect(read((await mini.check(before.stamp)).json).vault.owner?.id).toBe(passwords.user.profile.id);
    const linked = await passwords.open();
    expect(linked.id).toBe(initial.id);
    expect(linked.history.map((event) => event.action)).toEqual(["grant", "save"]);
    expect(available(passwords.user, linked.entries[0]!)).toBe(false);
    expect((await mini.write(await run(save(mini.user, local, secret)))).status).toBe(409);
    const [owner_grant] = await run(grants(mini.user, await mini.open()));
    expect((await mini.write(owner_grant)).status).toBe(200);
    const ready = await passwords.open();
    const { client, connection, user } = passwords;
    expect(await run(client.editor(connection, ready.stamp))).toEqual({ unchanged: true });
    expect(await run(synchronize(user, client, connection, ready))).toBe(ready);
    expect(Redacted.value(await run(reveal(passwords.user, ready, "codex")))).toEqual(secret);
    expect((await run(passwords.client.status(passwords.connection))).vaults).toEqual([]);
    const device = ready.devices.find((value) => value.machine_id === mini.machine_id)!;
    const revoke = await run(change_access(passwords.user, ready, device));
    const access = (request: typeof revoke) => run(passwords.client.editor_access(passwords.connection, request));
    await expect(access({ ...revoke, enabled: true })).rejects.toThrow();
    await access(revoke);
    await expect(access(revoke)).rejects.toThrow();
    expect((await mini.sync()).json).toEqual({ vault: null });
    expect((await mini.write(owner_grant)).status).toBe(403);
    const restricted = await run(synchronize(user, client, connection, ready));
    expect(restricted.stamp).not.toBe(ready.stamp);
    expect(available(mini.user, restricted.entries[0]!)).toBe(false);
    const rotated = { ...secret, secret: "synthetic-replacement" };
    await run(passwords.client.editor_write(passwords.connection, await run(save(passwords.user, restricted, rotated))));
    const restore = await run(change_access(passwords.user, restricted, restricted.devices.find((d) => d.machine_id === mini.machine_id)!));
    await access(restore);
    await passwords.open();
    const synced = await mini.open();
    expect(Redacted.value(await run(reveal(mini.user, synced, "codex")))).toEqual(rotated);
    const deletion = await run(remove(mini.user, synced, "codex"));
    expect((await mini.write(deletion)).status).toBe(200);
    expect((await desktop.write(packet)).status).toBe(409);
    const cleared = await passwords.open();
    expect(cleared.entries[0]).toMatchObject({ ciphertext: null, keys: [], action: "remove" });
    expect(cleared.history[0]?.action).toBe("remove");
    await rig.db.close();
  });

  it("recovers the last grant only with the current offline key after all computers are lost", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "recovery@example.org");
    const first = await computer(rig, account, "desktop");
    const vault = await first.open();
    const path = "/v1/editor-vault/recovery";
    const backup = await run(Crypto.create_identity);
    const next = {
      profile: backup.profile,
      signature: await run(Crypto.sign(backup, "editor-recovery", recovery(vault.id, null, backup.profile.id))),
    };
    const request = { vault: vault.id, previous: null, next };
    expect((await first.send(path, { ...request, next: { ...next, signature: first.body.signature } })).status).toBe(403);
    expect((await first.send(path, request)).status).toBe(200);
    expect((await first.send(path, request)).status).toBe(409);
    const current = await first.open();
    const secret = { kind: "gemini", secret: "synthetic-recovery" } as const;
    expect((await first.write(await run(save(first.user, current, secret)))).status).toBe(200);
    const revoked = await api(rig.app, "POST", "/v1/machines/" + first.machine_id + "/revoke", { headers: bearer(account.token) });
    expect(revoked.status).toBe(200);
    const second = await computer(rig, account, "replacement");
    const waiting = await second.open();
    expect(waiting.devices).toHaveLength(1);
    expect(waiting.recovery).toEqual(backup.profile);
    const forget = { vault: vault.id, previous: backup.profile.id, next: null };
    expect((await second.send(path, forget)).status).toBe(403);
    await expect(run(reveal(second.user, waiting, "antigravity"))).rejects.toThrow();
    const value = Redacted.value(await run(reveal(backup, waiting, "antigravity")));
    expect(value).toEqual(secret);
    expect((await second.write(await run(save(second.user, waiting, value)))).status).toBe(200);
    expect((await second.send(path, forget)).status).toBe(200);
    const [grant] = await run(grants(second.user, await second.open()));
    expect((await second.write(grant)).status).toBe(200);
    const recovered = await second.open();
    expect(recovered.recovery).toBeNull();
    await expect(run(reveal(backup, recovered, "antigravity"))).rejects.toThrow();
    expect(Redacted.value(await run(reveal(second.user, recovered, "antigravity")))).toEqual(secret);
    await rig.db.close();
  });

  it("lets the Passwords owner withdraw a recovery key after losing the last computer", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "withdraw@example.org");
    const passwords = await connect(rig, account);
    const first = await computer(rig, account, "lost");
    const vault = await first.open();
    const backup = await run(Crypto.create_identity);
    const next = {
      profile: backup.profile,
      signature: await run(Crypto.sign(backup, "editor-recovery", recovery(vault.id, null, backup.profile.id))),
    };
    expect((await first.send("/v1/editor-vault/recovery", { vault: vault.id, previous: null, next })).status).toBe(200);
    const secret = { kind: "openai", secret: "synthetic-offline" } as const;
    expect((await first.write(await run(save(first.user, await first.open(), secret)))).status).toBe(200);
    const revoke = await api(rig.app, "POST", "/v1/machines/" + first.machine_id + "/revoke", { headers: bearer(account.token) });
    expect(revoke.status).toBe(200);
    const current = await passwords.open();
    expect(current.devices).toHaveLength(0);
    expect(Redacted.value(await run(reveal(backup, current, "codex")))).toEqual(secret);
    const proof = await run(revoke_recovery(passwords.user, current));
    const withdraw = (request: typeof proof) => run(passwords.client.editor_access(passwords.connection, request));
    await expect(withdraw({ ...proof, signature: next.signature })).rejects.toThrow();
    await withdraw(proof);
    await expect(withdraw(proof)).rejects.toThrow();
    const updated = await passwords.open();
    expect(updated.recovery).toBeNull();
    await expect(run(reveal(backup, updated, "codex"))).rejects.toThrow();
    expect(Redacted.value(await run(reveal(passwords.user, updated, "codex")))).toEqual(secret);
    await rig.db.close();
  });

  it("rejects unproven identities, foreign accounts, recipient injection and revoked computers", async () => {
    const rig = await setup_rig();
    const alice = await signup(rig, "alice@example.org");
    const bob = await signup(rig, "bob@example.org");
    const first = await computer(rig, alice, "first");
    const second = await computer(rig, bob, "second");
    const vault = await first.open();
    const foreign = await second.open();
    expect(vault.id).not.toBe(foreign.id);
    const path = "/v1/editor-vault/sync";
    expect((await api(rig.app, "POST", path, { headers: bearer(alice.token), body: first.body })).status).toBe(401);
    expect((await first.send(path, second.body)).status).toBe(403);
    const different = await run(Crypto.create_identity);
    const signature = await run(Crypto.sign(different, "editor-device", registration(alice.account_id, first.machine_id, different.profile.id)));
    expect((await first.send(path, { profile: different.profile, signature })).status).toBe(403);
    const input = { kind: "anthropic", secret: "synthetic-key" } as const;
    const packet = await run(save(first.user, vault, input));
    expect((await second.write(packet)).status).toBe(403);
    expect((await first.write({ ...packet, revision: 2 })).status).toBe(403);
    expect((await first.write({ ...packet, secret: input.secret })).status).toBe(400);
    const injected = await run(save(first.user, { ...vault, devices: [...vault.devices, ...foreign.devices] }, input));
    expect((await first.write(injected)).status).toBe(409);
    const changed = { ...packet, revision: 2 };
    const skipped = { ...changed, signature: await run(Crypto.sign(first.user, "editor-revision", message(changed))) };
    expect((await first.write(skipped)).status).toBe(409);
    expect((await first.write(packet)).status).toBe(200);
    expect((await second.open()).entries).toEqual([]);
    const revoked = await api(rig.app, "POST", "/v1/machines/" + first.machine_id + "/revoke", { headers: bearer(alice.token) });
    expect(revoked.status).toBe(200);
    expect([401, 403]).toContain((await first.sync()).status);
    expect([401, 403]).toContain((await first.write(packet)).status);
    const replacement = await computer(rig, alice, "replacement");
    const fresh = await replacement.open();
    expect(fresh.devices.map((device) => device.label)).toEqual(["replacement"]);
    await expect(run(reveal(replacement.user, fresh, "claude"))).rejects.toThrow();
    expect((await replacement.write(await run(save(replacement.user, fresh, input)))).status).toBe(200);
    await rig.db.close();
  });
});
