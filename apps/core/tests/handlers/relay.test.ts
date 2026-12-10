import { describe, expect, it } from "vitest";
import {
  api,
  bearer,
  enroll_machine,
  machine_headers,
  new_machine_keys,
  setup_rig,
  signup,
  type MachineKeys,
  type TestRig,
} from "../helpers/http.ts";

describe("relay opaque tickets and monthly quotas", () => {
  it("mints a single-use opaque ticket, admits once, and enforces monthly quota", async () => {
    const rig = await setup_rig();
    const acct = await signup(rig, "relay@example.invalid");
    const { machine_id } = await enroll_machine(rig, { cookie: acct.cookie }, "desktop");
    const client_keys = await new_machine_keys();

    const quota0 = await api(rig.app, "GET", "/v1/relay/quota", { headers: bearer(acct.token) });
    expect(quota0.status).toBe(200);
    const q0 = quota0.json as { plan: string; bytes_used: number; bytes_limit: number; bytes_remaining: number };
    expect(q0.plan).toBe("free");
    expect(q0.bytes_used).toBe(0);
    expect(q0.bytes_remaining).toBe(q0.bytes_limit);

    const issued = await api(rig.app, "POST", "/v1/relay/ticket", {
      headers: bearer(acct.token),
      body: { machineId: machine_id, cnfPubX: client_keys.public_x },
    });
    expect(issued.status).toBe(200);
    const { ticket } = issued.json as { ticket: string };
    expect(ticket.startsWith("rtk_")).toBe(true);

    const admit1 = await api(rig.app, "POST", "/internal/relay/admit", {
      body: { ticket, accountId: acct.account_id, machineId: machine_id },
    });
    expect(admit1.status).toBe(200);
    const admitted = admit1.json as { role: string; cnf_pub_x: string };
    expect(admitted.role).toBe("client");
    expect(admitted.cnf_pub_x).toBe(client_keys.public_x);

    const admit2 = await api(rig.app, "POST", "/internal/relay/admit", {
      body: { ticket, accountId: acct.account_id, machineId: machine_id },
    });
    expect(admit2.status).toBe(401);

    const usage = await api(rig.app, "POST", "/internal/relay/usage", {
      body: { accountId: acct.account_id, deltaBytes: q0.bytes_limit },
    });
    expect(usage.status).toBe(200);

    const blocked = await api(rig.app, "POST", "/v1/relay/ticket", {
      headers: bearer(acct.token),
      body: { machineId: machine_id, cnfPubX: client_keys.public_x },
    });
    expect(blocked.status).toBe(429);
  });

  it("confirms a client channel key to its Forge only after the client's ticket was redeemed", async () => {
    const rig = await setup_rig();
    const acct = await signup(rig, "peer@example.invalid");
    const forge = await enroll_machine(rig, { cookie: acct.cookie }, "desktop");
    const other_forge = await enroll_machine(rig, { cookie: acct.cookie }, "laptop");
    const client_keys = await new_machine_keys();
    const stranger_keys = await new_machine_keys();

    const issued = await api(rig.app, "POST", "/v1/relay/ticket", {
      headers: bearer(acct.token),
      body: { machineId: forge.machine_id, cnfPubX: client_keys.public_x },
    });
    const { ticket } = issued.json as { ticket: string };

    expect((await ask_peer(rig, forge, client_keys.public_x)).status).toBe(403);

    const admitted = await api(rig.app, "POST", "/internal/relay/admit", {
      body: { ticket, accountId: acct.account_id, machineId: forge.machine_id },
    });
    expect(admitted.status).toBe(200);

    const confirmed = await ask_peer(rig, forge, client_keys.public_x);
    expect(confirmed.status).toBe(200);
    expect(confirmed.json).toEqual({ account_id: acct.account_id });
    expect((await ask_peer(rig, forge, stranger_keys.public_x)).status).toBe(403);
    expect((await ask_peer(rig, other_forge, client_keys.public_x)).status).toBe(403);
  });
});

describe("relay serving tickets", () => {
  it("lets a Forge serve only its own channel, never another machine's", async () => {
    const rig = await setup_rig();
    const acct = await signup(rig, "serve@example.invalid");
    const desktop = await enroll_machine(rig, { cookie: acct.cookie }, "desktop");
    const laptop = await enroll_machine(rig, { cookie: acct.cookie }, "laptop");

    const own = await ask_serving_ticket(rig, desktop, {});
    expect(own.status).toBe(200);
    const named_self = await ask_serving_ticket(rig, desktop, { machineId: desktop.machine_id });
    expect(named_self.status).toBe(200);

    const hijack = await ask_serving_ticket(rig, desktop, { machineId: laptop.machine_id });
    expect(hijack.status).toBe(403);

    const { ticket } = own.json as { ticket: string };
    const admitted = await api(rig.app, "POST", "/internal/relay/admit", {
      body: { ticket, accountId: acct.account_id, machineId: desktop.machine_id },
    });
    expect(admitted.status).toBe(200);
    expect((admitted.json as { role: string }).role).toBe("forge");
  });
});

async function ask_serving_ticket(
  rig: TestRig,
  forge: { machine_id: string; keys: MachineKeys },
  request: { machineId?: string },
) {
  const path = "/v1/relay/ticket";
  const body = JSON.stringify(request);
  return api(rig.app, "POST", path, {
    headers: await machine_headers(forge.machine_id, forge.keys, "POST", path, body),
    raw_body: body,
  });
}

async function ask_peer(rig: TestRig, forge: { machine_id: string; keys: MachineKeys }, cnf_pub_x: string) {
  const path = "/v1/relay/peer";
  const body = JSON.stringify({ cnfPubX: cnf_pub_x });
  return api(rig.app, "POST", path, {
    headers: await machine_headers(forge.machine_id, forge.keys, "POST", path, body),
    raw_body: body,
  });
}
