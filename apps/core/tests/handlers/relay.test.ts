import { describe, expect, it } from "vitest";
import { api, bearer, enroll_machine, new_machine_keys, setup_rig, signup } from "../helpers/http.ts";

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
});
