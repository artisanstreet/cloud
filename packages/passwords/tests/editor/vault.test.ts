import { Effect, Redacted } from "effect";
import { describe, expect, it } from "vitest";
import { create_identity, id, sign } from "../../src/crypto.ts";
import type { Vault } from "../../src/editor/model.ts";
import { message } from "../../src/editor/protocol.ts";
import { check_vault, grants, remove, reveal, save } from "../../src/editor/vault.ts";

const run = Effect.runPromise;

describe("Editor credential envelopes", () => {
  it("grants only active computers and independently rotates each engine", async () => {
    const owner = await run(create_identity);
    const desktop = await run(create_identity);
    const mini = await run(create_identity);
    const vault: Vault = {
      id: await run(id),
      owner: owner.profile,
      recovery: null,
      devices: [{ profile: desktop.profile, machine_id: "desktop", label: "Desktop", enabled: true, revision: 1 }],
      entries: [],
      history: [],
    };
    const a = { kind: "openai", secret: "synthetic-codex-key" } as const;
    const b = { kind: "claude-token", secret: "synthetic-claude-token" } as const;
    const codex = await run(save(desktop, vault, a));
    const claude = await run(save(owner, vault, b));
    const updated = {
      ...vault,
      devices: [
        { ...vault.devices[0]!, enabled: false, revision: 2 },
        { profile: mini.profile, machine_id: "mini", label: "Mini", enabled: true, revision: 1 },
      ],
      entries: [codex, claude],
    };
    expect(await run(grants(mini, updated))).toEqual([]);
    const entries = await run(grants(owner, updated));
    const shared = { ...updated, entries };
    expect(entries).toHaveLength(2);
    expect(entries[0]?.ciphertext).not.toBe(codex.ciphertext);
    expect(Redacted.value(await run(reveal(mini, shared, "codex")))).toEqual(a);
    expect(Redacted.value(await run(reveal(mini, shared, "claude")))).toEqual(b);
    await expect(run(reveal(desktop, shared, "codex"))).rejects.toThrow();
    expect(await run(grants(mini, shared))).toEqual([]);
    const deletion = await run(remove(owner, shared, "codex"));
    const deleted = { ...shared, entries: [deletion, entries[1]!] };
    expect(await run(grants(owner, deleted, shared))).toEqual([]);
    await expect(run(grants(owner, shared, deleted))).rejects.toThrow();
    await expect(run(grants(owner, vault, deleted))).rejects.toThrow();
    const fork = await run(save(owner, shared, a));
    await expect(run(grants(owner, { ...deleted, entries: [fork, entries[1]!] }, deleted))).rejects.toThrow();
    await expect(run(reveal(owner, deleted, "codex"))).rejects.toThrow();
    expect(Redacted.value(await run(reveal(owner, deleted, "claude")))).toEqual(b);
  });

  it("binds each key to a vault, identity, engine and revision, even after a malicious re-sign", async () => {
    const user = await run(create_identity);
    const vault: Vault = {
      id: await run(id), owner: user.profile, recovery: null, devices: [], entries: [], history: [],
    };
    const key = { kind: "gemini", secret: "synthetic-credential" } as const;
    const packet = await run(save(user, vault, key));
    await expect(run(save(user, vault, { ...key, secret: "line\nbreak" }))).rejects.toThrow();
    const foreign = { ...vault, id: await run(id), entries: [packet] };
    await expect(run(check_vault(user, foreign))).rejects.toThrow();
    for (const tampered of [
      { ...packet, vault: foreign.id },
      { ...packet, engine: "opencode" as const },
      { ...packet, revision: 2 },
    ]) {
      const signature = await run(sign(user, "editor-revision", message(tampered)));
      const altered = { ...vault, id: tampered.vault, entries: [{ ...tampered, signature }] };
      await expect(run(reveal(user, altered, tampered.engine))).rejects.toThrow();
    }
    const forged = { ...vault, owner: { ...user.profile, kem: (await run(create_identity)).profile.kem } };
    await expect(run(save(user, forged, key))).rejects.toThrow();
  });
});
