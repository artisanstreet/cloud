import { describe, expect, it } from "vitest";
import { api, bearer, enroll_machine, machine_headers, setup_rig, signup } from "../helpers/http.ts";

type Listed = { machines: { id: string; revoked_at: string | null }[] };

const path = "/v1/machines/self/revoke";

describe("a machine leaving its account", () => {
  it("takes only itself off and cannot act for the account afterwards", async () => {
    const rig = await setup_rig();
    const acct = await signup(rig, "leave@example.invalid");
    const server = await enroll_machine(rig, { cookie: acct.cookie }, "server");
    const desktop = await enroll_machine(rig, { cookie: acct.cookie }, "desktop");

    const left = await api(rig.app, "POST", path, {
      headers: await machine_headers(server.machine_id, server.keys, "POST", path, ""),
    });
    expect(left.status).toBe(200);

    const listed = await api(rig.app, "GET", "/v1/machines", { headers: bearer(acct.token) });
    const live = (listed.json as Listed).machines.filter((machine) => machine.revoked_at === null);
    expect(live.map((machine) => machine.id)).toEqual([desktop.machine_id]);

    const again = await api(rig.app, "POST", path, {
      headers: await machine_headers(server.machine_id, server.keys, "POST", path, ""),
    });
    expect(again.status).toBe(401);
  });

  it("refuses a signed-in session, which names the machine it removes", async () => {
    const rig = await setup_rig();
    const acct = await signup(rig, "session@example.invalid");
    const server = await enroll_machine(rig, { cookie: acct.cookie }, "server");

    const refused = await api(rig.app, "POST", path, { headers: bearer(acct.token) });
    expect(refused.status).toBe(401);

    const listed = await api(rig.app, "GET", "/v1/machines", { headers: bearer(acct.token) });
    expect((listed.json as Listed).machines).toMatchObject([{ id: server.machine_id, revoked_at: null }]);
  });
});
