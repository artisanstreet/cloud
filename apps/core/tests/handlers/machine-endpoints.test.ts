import { describe, expect, it } from "vitest";
import {
  api,
  bearer,
  enroll_machine,
  machine_headers,
  setup_rig,
  signup,
  type MachineKeys,
  type TestRig,
} from "../helpers/http.ts";

type Listed = { machines: { id: string; endpoints: unknown[]; endpoints_at: string | null }[] };

describe("machine endpoints", () => {
  it("lets a machine publish where it can be reached directly, for the other machines on its account", async () => {
    const rig = await setup_rig();
    const acct = await signup(rig, "lan@example.invalid");
    const desktop = await enroll_machine(rig, { cookie: acct.cookie }, "desktop");
    const mini = await enroll_machine(rig, { cookie: acct.cookie }, "mac mini");
    const endpoints = [
      { kind: "lan", address: "192.168.0.49", port: 47910 },
      { kind: "overlay", address: "100.101.102.103", port: 47910 },
      { kind: "overlay", address: "fdaa:0:1::3", port: 47910 },
    ];

    const published = await publish(rig, desktop, { endpoints });
    expect(published.status).toBe(200);

    const listed = await list(rig, mini);
    expect(listed.status).toBe(200);
    const entry = (listed.json as Listed).machines.find((machine) => machine.id === desktop.machine_id);
    expect(entry?.endpoints).toEqual(endpoints);
    expect(entry?.endpoints_at).not.toBeNull();

    const replaced = await publish(rig, desktop, { endpoints: [{ kind: "lan", address: "192.168.0.50", port: 47911 }] });
    expect(replaced.status).toBe(200);
    const relisted = await api(rig.app, "GET", "/v1/machines", { headers: bearer(acct.token) });
    const moved = (relisted.json as Listed).machines.find((machine) => machine.id === desktop.machine_id);
    expect(moved?.endpoints).toEqual([{ kind: "lan", address: "192.168.0.50", port: 47911 }]);
    const silent = (relisted.json as Listed).machines.find((machine) => machine.id === mini.machine_id);
    expect(silent).toMatchObject({ endpoints: [], endpoints_at: null });
  });

  it("refuses addresses that are not IP literals, bad ports and oversized lists", async () => {
    const rig = await setup_rig();
    const acct = await signup(rig, "strict@example.invalid");
    const desktop = await enroll_machine(rig, { cookie: acct.cookie }, "desktop");

    const hostname = await publish(rig, desktop, { endpoints: [{ kind: "lan", address: "desktop.local", port: 47910 }] });
    expect(hostname.status).toBe(400);
    const port = await publish(rig, desktop, { endpoints: [{ kind: "lan", address: "10.0.0.2", port: 0 }] });
    expect(port.status).toBe(400);
    const kind = await publish(rig, desktop, { endpoints: [{ kind: "relay", address: "10.0.0.2", port: 1 }] });
    expect(kind.status).toBe(400);
    const many = await publish(rig, desktop, {
      endpoints: Array.from({ length: 17 }, (_, index) => ({ kind: "lan", address: `10.0.0.${index + 1}`, port: 47910 })),
    });
    expect(many.status).toBe(400);
  });

  it("keeps a machine's endpoints away from other accounts and refuses a revoked machine", async () => {
    const rig = await setup_rig();
    const acct = await signup(rig, "owner@example.invalid");
    const stranger = await signup(rig, "stranger@example.invalid");
    const desktop = await enroll_machine(rig, { cookie: acct.cookie }, "desktop");
    const theirs = await enroll_machine(rig, { cookie: stranger.cookie }, "theirs");
    expect((await publish(rig, desktop, { endpoints: [{ kind: "lan", address: "192.168.1.2", port: 47910 }] })).status).toBe(200);

    const seen = await list(rig, theirs);
    expect((seen.json as Listed).machines.map((machine) => machine.id)).toEqual([theirs.machine_id]);

    const revoked = await api(rig.app, "POST", `/v1/machines/${desktop.machine_id}/revoke`, { headers: bearer(acct.token) });
    expect(revoked.status).toBe(200);
    const after = await publish(rig, desktop, { endpoints: [] });
    expect(after.status).toBe(401);
  });
});

async function publish(rig: TestRig, forge: { machine_id: string; keys: MachineKeys }, body: unknown) {
  const path = "/v1/machines/self/endpoints";
  const raw = JSON.stringify(body);
  return api(rig.app, "POST", path, {
    headers: await machine_headers(forge.machine_id, forge.keys, "POST", path, raw),
    raw_body: raw,
  });
}

async function list(rig: TestRig, forge: { machine_id: string; keys: MachineKeys }) {
  const path = "/v1/machines";
  return api(rig.app, "GET", path, {
    headers: await machine_headers(forge.machine_id, forge.keys, "GET", path, ""),
  });
}
