import { describe, expect, it } from "vitest";
import {
  api,
  bearer,
  enroll_machine,
  machine_headers,
  new_machine_keys,
  relay_internal,
  setup_rig,
  sha256_hex_str,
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
      headers: relay_internal,
      body: { ticket, accountId: acct.account_id, machineId: machine_id },
    });
    expect(admit1.status).toBe(200);
    const admitted = admit1.json as { role: string; cnf_pub_x: string };
    expect(admitted.role).toBe("client");
    expect(admitted.cnf_pub_x).toBe(client_keys.public_x);

    const admit2 = await api(rig.app, "POST", "/internal/relay/admit", {
      headers: relay_internal,
      body: { ticket, accountId: acct.account_id, machineId: machine_id },
    });
    expect(admit2.status).toBe(401);

    const usage = await api(rig.app, "POST", "/internal/relay/usage", {
      headers: relay_internal,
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
      headers: relay_internal,
      body: { ticket, accountId: acct.account_id, machineId: forge.machine_id },
    });
    expect(admitted.status).toBe(200);

    const confirmed = await ask_peer(rig, forge, client_keys.public_x);
    expect(confirmed.status).toBe(200);
    expect(confirmed.json).toMatchObject({ account_id: acct.account_id });
    expect((await ask_peer(rig, forge, client_keys.public_x, sha256_hex_str(ticket))).status).toBe(403);
    expect((await ask_peer(rig, forge, stranger_keys.public_x)).status).toBe(403);
    expect((await ask_peer(rig, other_forge, client_keys.public_x)).status).toBe(403);
  });
});

describe("direct channel admission", () => {
  async function channel() {
    const rig = await setup_rig();
    const account = await signup(rig, "direct@example.invalid");
    const forge = await enroll_machine(rig, account, "desktop");
    const client = await new_machine_keys();
    const issued = await api(rig.app, "POST", "/v1/relay/ticket", {
      headers: bearer(account.token),
      body: { machineId: forge.machine_id, cnfPubX: client.public_x },
    });
    expect(issued.status).toBe(200);
    const { ticket, expires_at, quota } = issued.json as {
      ticket: string;
      expires_at: string;
      quota: { bytes_limit: number };
    };
    const hash = sha256_hex_str(ticket);
    const connect = () => ask_peer(rig, forge, client.public_x, hash);
    return { rig, account, forge, client, ticket, hash, expires_at, quota, connect };
  }

  it("redeems a client ticket once for its own machine and channel key", async () => {
    const { rig, account, forge, client, hash, ticket, connect } = await channel();
    const laptop = await enroll_machine(rig, account, "laptop");
    const other = await new_machine_keys();
    expect((await ask_peer(rig, forge, client.public_x)).status).toBe(403);
    expect((await ask_peer(rig, laptop, client.public_x, hash)).status).toBe(403);
    expect((await ask_peer(rig, forge, other.public_x, hash)).status).toBe(403);
    expect((await ask_peer(rig, forge, client.public_x, sha256_hex_str("unissued"))).status).toBe(403);
    const attempts = await Promise.all([connect(), connect()]);
    expect(attempts.map((a) => a.status).sort()).toEqual([200, 403]);
    expect(attempts.find((a) => a.status === 200)?.json).toEqual({
      account_id: account.account_id,
      plus: false,
      capabilities: { remote_desktop: false },
    });
    expect((await connect()).status).toBe(403);
    expect((await ask_peer(rig, forge, client.public_x)).status).toBe(403);
    const replay = await api(rig.app, "POST", "/internal/relay/admit", {
      headers: relay_internal,
      body: { ticket, accountId: account.account_id, machineId: forge.machine_id },
    });
    expect(replay.status).toBe(401);
  });

  it("refuses expired tickets and never admits a client with a serving ticket", async () => {
    const { rig, forge, expires_at, connect } = await channel();
    const serving = await ask_serving_ticket(rig, forge, {});
    const { ticket } = serving.json as { ticket: string };
    expect((await ask_peer(rig, forge, forge.keys.public_x, sha256_hex_str(ticket))).status).toBe(403);
    rig.set_now(Date.parse(expires_at));
    expect((await connect()).status).toBe(403);
  });

  it("checks the current quota again when the client connects", async () => {
    const { rig, account, quota, connect } = await channel();
    const usage = await api(rig.app, "POST", "/internal/relay/usage", {
      headers: relay_internal,
      body: { accountId: account.account_id, deltaBytes: quota.bytes_limit },
    });
    expect(usage.status).toBe(200);
    expect((await connect()).status).toBe(429);
  });

  it("refuses an unused ticket after the account removes the machine", async () => {
    const { rig, account, forge, connect } = await channel();
    const removed = await api(rig.app, "POST", `/v1/machines/${forge.machine_id}/revoke`, {
      headers: bearer(account.token),
    });
    expect(removed.status).toBe(200);
    expect((await connect()).status).toBe(401);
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
    expect(hijack.status).toBe(400);

    const { ticket } = own.json as { ticket: string };
    const admitted = await api(rig.app, "POST", "/internal/relay/admit", {
      headers: relay_internal,
      body: { ticket, accountId: acct.account_id, machineId: desktop.machine_id },
    });
    expect(admitted.status).toBe(200);
    expect((admitted.json as { role: string }).role).toBe("forge");
  });
});

describe("machine to machine dialing", () => {
  it("lets a Forge dial another machine on its account as a client its peer then confirms", async () => {
    const rig = await setup_rig();
    const acct = await signup(rig, "dial@example.invalid");
    const desktop = await enroll_machine(rig, { cookie: acct.cookie }, "desktop");
    const mini = await enroll_machine(rig, { cookie: acct.cookie }, "mac mini");
    const channel = await new_machine_keys();

    const listed = await ask_machines(rig, desktop);
    expect(listed.status).toBe(200);
    const machines = (listed.json as { machines: { id: string; label: string }[] }).machines;
    expect(machines.map((machine) => machine.label).sort()).toEqual(["desktop", "mac mini"]);

    const issued = await ask_serving_ticket(rig, desktop, { machineId: mini.machine_id, cnfPubX: channel.public_x });
    expect(issued.status).toBe(200);
    const { ticket } = issued.json as { ticket: string };
    const admitted = await api(rig.app, "POST", "/internal/relay/admit", {
      headers: relay_internal,
      body: { ticket, accountId: acct.account_id, machineId: mini.machine_id },
    });
    expect(admitted.status).toBe(200);
    const admission = admitted.json as { role: string; cnf_pub_x: string };
    expect(admission.role).toBe("client");
    expect(admission.cnf_pub_x).toBe(channel.public_x);

    const confirmed = await ask_peer(rig, mini, channel.public_x);
    expect(confirmed.status).toBe(200);
    expect(confirmed.json).toMatchObject({ account_id: acct.account_id });
  });

  it("refuses to dial a revoked machine or one on another account", async () => {
    const rig = await setup_rig();
    const acct = await signup(rig, "owner@example.invalid");
    const stranger = await signup(rig, "stranger@example.invalid");
    const desktop = await enroll_machine(rig, { cookie: acct.cookie }, "desktop");
    const retired = await enroll_machine(rig, { cookie: acct.cookie }, "retired");
    const theirs = await enroll_machine(rig, { cookie: stranger.cookie }, "theirs");
    const channel = await new_machine_keys();

    const revoked = await api(rig.app, "POST", `/v1/machines/${retired.machine_id}/revoke`, {
      headers: bearer(acct.token),
    });
    expect(revoked.status).toBe(200);

    const to_retired = await ask_serving_ticket(rig, desktop, { machineId: retired.machine_id, cnfPubX: channel.public_x });
    expect(to_retired.status).toBe(403);
    const to_theirs = await ask_serving_ticket(rig, desktop, { machineId: theirs.machine_id, cnfPubX: channel.public_x });
    expect(to_theirs.status).toBe(403);

    const listed = await ask_machines(rig, theirs);
    const ids = (listed.json as { machines: { id: string }[] }).machines.map((machine) => machine.id);
    expect(ids).toEqual([theirs.machine_id]);
  });
});

describe("internal relay token fail-closed auth", () => {
  it("returns 404 without mutating state when RELAY_INTERNAL_TOKEN is unset or whitespace-only", async () => {
    for (const token_value of [undefined, "", "   \t\n  "]) {
      const rig = await setup_rig({ vars: { RELAY_INTERNAL_TOKEN: token_value } });
      const acct = await signup(rig, "failclosed@example.invalid");
      const { machine_id } = await enroll_machine(rig, { cookie: acct.cookie }, "desktop");
      const client_keys = await new_machine_keys();

      const issued = await api(rig.app, "POST", "/v1/relay/ticket", {
        headers: bearer(acct.token),
        body: { machineId: machine_id, cnfPubX: client_keys.public_x },
      });
      expect(issued.status).toBe(200);
      const { ticket } = issued.json as { ticket: string };

      const admit_no_hdr = await api(rig.app, "POST", "/internal/relay/admit", {
        body: { ticket, accountId: acct.account_id, machineId: machine_id },
      });
      expect(admit_no_hdr.status).toBe(404);

      const admit_empty_hdr = await api(rig.app, "POST", "/internal/relay/admit", {
        headers: { "x-relay-internal-token": "" },
        body: { ticket, accountId: acct.account_id, machineId: machine_id },
      });
      expect(admit_empty_hdr.status).toBe(404);

      const usage_no_hdr = await api(rig.app, "POST", "/internal/relay/usage", {
        body: { accountId: acct.account_id, deltaBytes: 12345 },
      });
      expect(usage_no_hdr.status).toBe(404);

      const quota = await api(rig.app, "GET", "/v1/relay/quota", { headers: bearer(acct.token) });
      expect(quota.status).toBe(200);
      expect((quota.json as { bytes_used: number }).bytes_used).toBe(0);
    }
  });

  it("returns 404 when x-relay-internal-token header is missing or mismatched", async () => {
    const rig = await setup_rig({ vars: { RELAY_INTERNAL_TOKEN: "expected-secret-token" } });
    const acct = await signup(rig, "mismatch@example.invalid");
    const { machine_id } = await enroll_machine(rig, { cookie: acct.cookie }, "desktop");
    const client_keys = await new_machine_keys();

    const issued = await api(rig.app, "POST", "/v1/relay/ticket", {
      headers: bearer(acct.token),
      body: { machineId: machine_id, cnfPubX: client_keys.public_x },
    });
    expect(issued.status).toBe(200);
    const { ticket } = issued.json as { ticket: string };

    const admit_missing = await api(rig.app, "POST", "/internal/relay/admit", {
      body: { ticket, accountId: acct.account_id, machineId: machine_id },
    });
    expect(admit_missing.status).toBe(404);

    const admit_wrong = await api(rig.app, "POST", "/internal/relay/admit", {
      headers: { "x-relay-internal-token": "wrong-token" },
      body: { ticket, accountId: acct.account_id, machineId: machine_id },
    });
    expect(admit_wrong.status).toBe(404);

    const usage_wrong = await api(rig.app, "POST", "/internal/relay/usage", {
      headers: { "x-relay-internal-token": "wrong-token" },
      body: { accountId: acct.account_id, deltaBytes: 12345 },
    });
    expect(usage_wrong.status).toBe(404);

    const quota = await api(rig.app, "GET", "/v1/relay/quota", { headers: bearer(acct.token) });
    expect(quota.status).toBe(200);
    expect((quota.json as { bytes_used: number }).bytes_used).toBe(0);

    const admit_ok = await api(rig.app, "POST", "/internal/relay/admit", {
      headers: { "x-relay-internal-token": "expected-secret-token" },
      body: { ticket, accountId: acct.account_id, machineId: machine_id },
    });
    expect(admit_ok.status).toBe(200);
  });
});

async function ask_machines(rig: TestRig, forge: { machine_id: string; keys: MachineKeys }) {
  const path = "/v1/machines";
  return api(rig.app, "GET", path, {
    headers: await machine_headers(forge.machine_id, forge.keys, "GET", path, ""),
  });
}

async function ask_serving_ticket(
  rig: TestRig,
  forge: { machine_id: string; keys: MachineKeys },
  request: { machineId?: string; cnfPubX?: string },
) {
  const path = "/v1/relay/ticket";
  const body = JSON.stringify(request);
  return api(rig.app, "POST", path, {
    headers: await machine_headers(forge.machine_id, forge.keys, "POST", path, body),
    raw_body: body,
  });
}

async function ask_peer(
  rig: TestRig,
  forge: { machine_id: string; keys: MachineKeys },
  cnf_pub_x: string,
  direct_ticket_hash?: string,
) {
  const path = "/v1/relay/peer";
  const body = JSON.stringify({ cnfPubX: cnf_pub_x, directTicketHash: direct_ticket_hash });
  return api(rig.app, "POST", path, {
    headers: await machine_headers(forge.machine_id, forge.keys, "POST", path, body),
    raw_body: body,
  });
}
