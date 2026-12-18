import { describe, expect, it } from "vitest";
import { api, bearer, enroll_machine, machine_headers, setup_rig, signup, type TestRig, type Account } from "../../helpers/http.ts";
import { base64url_encode } from "../../../src/crypto.ts";

const prefix = "/v1/editor/settings/";
const encode = (value: string) => base64url_encode(new TextEncoder().encode("\0".repeat(28) + value));
const key = (fill: string) => fill.repeat(43);
type Edit = { key: string; previous: number; value: string | null };

const computer = async (rig: TestRig, owner: Account, label: string) => {
  const { machine_id, keys } = await enroll_machine(rig, owner, label);
  const request = async (operation: string, input: unknown) => {
    const path = prefix + operation;
    const raw_body = JSON.stringify(input);
    const headers = await machine_headers(machine_id, keys, "POST", path, raw_body);
    return api(rig.app, "POST", path, { headers, raw_body });
  };
  const pull = (after: number) => request("pull", { after });
  const push = (...entries: Edit[]) => request("push", { entries });
  const revoke = () => api(rig.app, "POST", "/v1/machines/" + machine_id + "/revoke", { headers: bearer(owner.token) });
  return { request, pull, push, revoke };
};

describe("account settings", () => {
  it("carries every computer's changes and removals to the others in order", async () => {
    const rig = await setup_rig();
    const owner = await signup(rig, "owner@example.org");
    const desktop = await computer(rig, owner, "desktop");
    const mini = await computer(rig, owner, "mini");
    expect((await mini.pull(0)).json).toEqual({ account_id: owner.account_id, head: 0, entries: [] });
    const prompt = { key: key("p"), previous: 0, value: encode("prompt") };
    const memory = { key: key("m"), previous: 0, value: encode("memory") };
    expect((await desktop.push(prompt, memory)).json).toEqual({
      results: [{ key: prompt.key, revision: 1 }, { key: memory.key, revision: 2 }],
    });
    const first = await mini.pull(0);
    expect(first.headers.get("cache-control")).toBe("no-store");
    expect(first.json).toEqual({
      account_id: owner.account_id,
      head: 2,
      entries: [
        { key: prompt.key, revision: 1, value: prompt.value },
        { key: memory.key, revision: 2, value: memory.value },
      ],
    });
    expect((await mini.push({ ...memory, previous: 2, value: null })).json).toEqual({
      results: [{ key: memory.key, revision: 3 }],
    });
    expect((await desktop.pull(2)).json).toEqual({
      account_id: owner.account_id, head: 3, entries: [{ key: memory.key, revision: 3, value: null }],
    });
    await rig.db.close();
  });

  it("refuses only the edits made against an older revision", async () => {
    const rig = await setup_rig();
    const owner = await signup(rig, "owner@example.org");
    const desktop = await computer(rig, owner, "desktop");
    const mini = await computer(rig, owner, "mini");
    const theme = { key: key("t"), previous: 0, value: encode("dark") };
    const other = { key: key("o"), previous: 0, value: encode("other") };
    await desktop.push(theme);
    expect((await mini.push({ ...theme, value: encode("light") }, other)).json).toEqual({
      results: [{ key: theme.key, revision: null }, { key: other.key, revision: 3 }],
    });
    const { entries } = (await mini.pull(0)).json as { entries: { key: string; value: string }[] };
    expect(entries.map((entry) => [entry.key, entry.value])).toEqual([[theme.key, theme.value], [other.key, other.value]]);
    await rig.db.close();
  });

  it("answers a large account in pages that never skip an entry", async () => {
    const rig = await setup_rig();
    const owner = await signup(rig, "owner@example.org");
    const desktop = await computer(rig, owner, "desktop");
    const big = encode("x".repeat(2_000_000));
    for (const fill of ["a", "b", "c", "d", "e", "f"]) {
      expect((await desktop.push({ key: key(fill), previous: 0, value: big })).status).toBe(200);
    }
    const seen: string[] = [];
    let after = 0;
    for (;;) {
      const page = (await desktop.pull(after)).json as { entries: { key: string; revision: number }[] };
      expect(page.entries.length).toBeLessThan(6);
      if (page.entries.length === 0) break;
      for (const entry of page.entries) {
        seen.push(entry.key);
        after = entry.revision;
      }
    }
    expect(seen).toEqual(["a", "b", "c", "d", "e", "f"].map(key));
    await rig.db.close();
  });

  it("keeps accounts apart and stops answering a revoked computer", async () => {
    const rig = await setup_rig();
    const alice = await signup(rig, "alice@example.org");
    const bob = await signup(rig, "bob@example.org");
    const desktop = await computer(rig, alice, "desktop");
    const stranger = await computer(rig, bob, "stranger");
    const edit = { key: key("s"), previous: 0, value: encode("alice") };
    await desktop.push(edit);
    expect((await stranger.pull(0)).json).toEqual({ account_id: bob.account_id, head: 0, entries: [] });
    expect((await stranger.push({ ...edit, value: encode("bob") })).json).toEqual({ results: [{ key: edit.key, revision: 1 }] });
    const unlocked = [await desktop.request("key", { version: 1 }), await stranger.request("key", { version: 1 })];
    expect(unlocked.map(({ status }) => status)).toEqual([200, 200]);
    expect(unlocked[0]?.json).not.toEqual(unlocked[1]?.json);
    for (const entries of [[], [edit, edit], [{ ...edit, key: "prompt" }], [{ ...edit, value: "abc" }], [{ ...edit, account_id: bob.account_id }]]) {
      expect((await desktop.request("push", { entries })).status).toBe(400);
    }
    const browser = await api(rig.app, "POST", prefix + "pull", { headers: bearer(alice.token), body: { after: 0 } });
    expect(browser.status).toBe(401);
    await desktop.revoke();
    expect((await desktop.pull(0)).status).toBe(401);
    expect((await desktop.push({ ...edit, previous: 1 })).status).toBe(401);
    await rig.db.close();
  });
});
