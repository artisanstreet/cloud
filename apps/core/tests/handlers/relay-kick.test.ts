import { afterEach, describe, expect, it, vi } from "vitest";
import { admin, api, enroll_machine, machine_headers, setup_rig, signup } from "../helpers/http.ts";

const RELAY = "https://relay.test.invalid";
const ORIGIN = { origin: "http://localhost" };

interface Kick {
  readonly method: string;
  readonly url: string;
  readonly token: string | null;
}

const watch_relay = (answer: () => Promise<Response> = () => Promise.resolve(Response.json({ kicked: true }))) => {
  const kicks: Kick[] = [];
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    kicks.push({ method: request.method, url: request.url, token: request.headers.get("x-relay-internal-token") });
    return answer();
  });
  return kicks;
};

const kick_of = (account_id: string, machine_id: string): Kick => ({
  method: "DELETE",
  url: `${RELAY}/internal/kick/${account_id}/${machine_id}`,
  token: "test-relay-internal-token",
});

const account_with_computers = async (email: string) => {
  const rig = await setup_rig({ vars: { CORE_RELAY_ORIGIN: RELAY } });
  const account = await signup(rig, email);
  const desktop = await enroll_machine(rig, { cookie: account.cookie }, "desktop");
  const laptop = await enroll_machine(rig, { cookie: account.cookie }, "laptop");
  const browser = { cookie: account.cookie, ...ORIGIN };
  return { rig, account, desktop, laptop, browser };
};

const by_url = (kicks: ReadonlyArray<Kick>) => [...kicks].sort((a, b) => a.url.localeCompare(b.url));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("live relay connections of computers that lose access", () => {
  it("drops a computer from the relay as soon as it is removed from the account", async () => {
    const { rig, account, desktop, browser } = await account_with_computers("remove@example.com");
    const kicks = watch_relay();

    const removed = await api(rig.app, "POST", `/v1/machines/${desktop.machine_id}/revoke`, { headers: browser });

    expect(removed.status).toBe(200);
    expect(kicks).toEqual([kick_of(account.account_id, desktop.machine_id)]);
  });

  it("drops a computer that takes itself off the account", async () => {
    const { rig, account, laptop } = await account_with_computers("leave@example.com");
    const kicks = watch_relay();
    const path = "/v1/machines/self/revoke";

    const left = await api(rig.app, "POST", path, {
      headers: await machine_headers(laptop.machine_id, laptop.keys, "POST", path, ""),
    });

    expect(left.status).toBe(200);
    expect(kicks).toEqual([kick_of(account.account_id, laptop.machine_id)]);
  });

  it("still removes the computer when the relay refuses or cannot be reached", async () => {
    const { rig, desktop, laptop, browser } = await account_with_computers("down@example.com");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const listed = async () =>
      ((await api(rig.app, "GET", "/v1/machines", { headers: browser })).json as {
        machines: { id: string; revoked_at: string | null }[];
      }).machines.filter((machine) => machine.revoked_at === null).map((machine) => machine.id);

    watch_relay(() => Promise.resolve(Response.json({ error: "not found" }, { status: 404 })));
    const refused = await api(rig.app, "POST", `/v1/machines/${desktop.machine_id}/revoke`, { headers: browser });
    watch_relay(() => Promise.reject(new TypeError("connection refused")));
    const unreachable = await api(rig.app, "POST", `/v1/machines/${laptop.machine_id}/revoke`, { headers: browser });

    expect([refused.status, unreachable.status]).toEqual([200, 200]);
    expect(await listed()).toEqual([]);
    const warnings = log.mock.calls.map((args) => args.join(" ")).filter((line) => line.includes("relay kick failed"));
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain(desktop.machine_id);
    expect(warnings[0]).toContain("reason=rejected");
    expect(warnings[1]).toContain(laptop.machine_id);
    expect(warnings[1]).toContain("reason=transport");
    log.mockRestore();
  });

  it("drops every computer still on the account when signing out everywhere", async () => {
    const { rig, account, desktop, laptop, browser } = await account_with_computers("everywhere@example.com");
    await api(rig.app, "POST", `/v1/machines/${desktop.machine_id}/revoke`, { headers: browser });
    const tablet = await enroll_machine(rig, { cookie: account.cookie }, "tablet");
    const kicks = watch_relay();

    const signed_out = await api(rig.app, "POST", "/v1/sessions/revoke-all", { headers: browser });

    expect(signed_out.status).toBe(200);
    expect(by_url(kicks)).toEqual(
      by_url([kick_of(account.account_id, laptop.machine_id), kick_of(account.account_id, tablet.machine_id)]),
    );
  });

  it("drops every computer when the account is turned off", async () => {
    const { rig, account, desktop, laptop, browser } = await account_with_computers("off@example.com");
    const kicks = watch_relay();

    const disabled = await api(rig.app, "POST", "/v1/account/disable", { headers: browser });

    expect(disabled.status).toBe(200);
    expect(by_url(kicks)).toEqual(
      by_url([kick_of(account.account_id, desktop.machine_id), kick_of(account.account_id, laptop.machine_id)]),
    );
  });

  it("drops every computer when a deleted account is purged", async () => {
    const { rig, account, desktop, laptop, browser } = await account_with_computers("purged@example.com");
    await api(rig.app, "POST", "/v1/account/deletion/request", { headers: browser, body: {} });
    await rig.db.exec(
      `update deletion_requests set purge_after = now() - interval '1 minute' where account_id = '${account.account_id}'`,
    );
    const kicks = watch_relay();

    const janitor = await api(rig.app, "POST", "/v1/admin/janitor", { headers: admin });

    expect((janitor.json as { purged_accounts: string[] }).purged_accounts).toEqual([account.account_id]);
    expect(by_url(kicks)).toEqual(
      by_url([kick_of(account.account_id, desktop.machine_id), kick_of(account.account_id, laptop.machine_id)]),
    );
  });
});
