import { describe, expect, it } from "vitest";
import { api, bearer, enroll_machine, machine_headers, setup_rig, signup } from "../helpers/http.ts";

type Listed = { machines: { id: string; label: string }[] };

const path_of = (id: string) => `/v1/machines/${id}/rename`;

describe("renaming a computer", () => {
  it("shows the trimmed name to the account and to its other computers", async () => {
    const rig = await setup_rig();
    const acct = await signup(rig, "rename@example.invalid");
    const mac = await enroll_machine(rig, { cookie: acct.cookie }, "Mac");
    const desktop = await enroll_machine(rig, { cookie: acct.cookie }, "desktop");

    const renamed = await api(rig.app, "POST", path_of(mac.machine_id), {
      headers: bearer(acct.token),
      body: { label: "  Studio Mac " },
    });
    expect(renamed.status).toBe(200);
    expect(renamed.json).toEqual({ label: "Studio Mac" });

    const expected = [[desktop.machine_id, "desktop"], [mac.machine_id, "Studio Mac"]].sort();
    const names = (json: unknown) => (json as Listed).machines.map(({ id, label }) => [id, label]).sort();
    const session = await api(rig.app, "GET", "/v1/machines", { headers: bearer(acct.token) });
    expect(names(session.json)).toEqual(expected);
    const machine = await api(rig.app, "GET", "/v1/machines", {
      headers: await machine_headers(desktop.machine_id, desktop.keys, "GET", "/v1/machines", ""),
    });
    expect(names(machine.json)).toEqual(expected);
  });

  it("refuses blank names, other accounts and removed computers", async () => {
    const rig = await setup_rig();
    const owner = await signup(rig, "owner@example.invalid");
    const other = await signup(rig, "other@example.invalid");
    const mac = await enroll_machine(rig, { cookie: owner.cookie }, "Mac");
    const rename = (token: string, label: string) =>
      api(rig.app, "POST", path_of(mac.machine_id), { headers: bearer(token), body: { label } });

    expect((await rename(owner.token, "   ")).status).toBe(400);
    expect((await rename(other.token, "Mine now")).status).toBe(404);
    const listed = await api(rig.app, "GET", "/v1/machines", { headers: bearer(owner.token) });
    expect((listed.json as Listed).machines).toMatchObject([{ id: mac.machine_id, label: "Mac" }]);

    await api(rig.app, "POST", `/v1/machines/${mac.machine_id}/revoke`, { headers: bearer(owner.token), body: {} });
    expect((await rename(owner.token, "Back again")).status).toBe(404);
  });
});
