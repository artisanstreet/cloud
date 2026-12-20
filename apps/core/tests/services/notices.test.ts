import { describe, expect, it, vi } from "vitest";
import { admin, api, enroll_machine, setup_rig, signup, totp_code_at, type Account, type TestRig } from "../helpers/http.ts";

const browser = (account: Account) => ({ cookie: account.cookie, origin: "http://localhost" });

const notices = (rig: TestRig) => rig.mail.filter((mail) => !mail.subject.startsWith("Sign in to"));

const sign_out_everywhere = async (rig: TestRig, email: string) => {
  const account = await signup(rig, email);
  return api(rig.app, "POST", "/v1/sessions/revoke-all", { headers: browser(account) });
};

describe("security notices", () => {
  it("says when the account will be deleted and how to keep it, then confirms the deletion", async () => {
    const rig = await setup_rig({ vars: { SITE_PUBLIC_BASE_URL: "https://site.test.invalid" } });
    rig.set_now(Date.parse("2027-03-02T10:00:00Z"));
    const account = await signup(rig, "leaving@example.com");

    const requested = await api(rig.app, "POST", "/v1/account/deletion/request", { headers: browser(account), body: {} });

    expect(requested.status).toBe(200);
    expect(notices(rig).map(({ to, subject }) => ({ to, subject }))).toEqual([
      { to: "leaving@example.com", subject: "Your Artisan account will be deleted" },
    ]);
    expect(notices(rig)[0]!.text).toContain("deleted on 1 April 2027");
    expect(notices(rig)[0]!.text).toContain("sign in at https://site.test.invalid before then");

    await rig.db.exec(
      `update deletion_requests set purge_after = now() - interval '1 minute' where account_id = '${account.account_id}'`,
    );
    const janitor = await api(rig.app, "POST", "/v1/admin/janitor", { headers: admin });

    expect((janitor.json as { purged_accounts: string[] }).purged_accounts).toEqual([account.account_id]);
    expect(notices(rig).map(({ to, subject }) => ({ to, subject }))).toEqual([
      { to: "leaving@example.com", subject: "Your Artisan account will be deleted" },
      { to: "leaving@example.com", subject: "Your Artisan account was deleted" },
    ]);
  });

  it("tells the owner when two-step sign-in is turned off, and not when a wrong code is refused", async () => {
    const rig = await setup_rig();
    rig.set_now(Date.now());
    const started = rig.now();
    const account = await signup(rig, "twostep@example.com");
    const enrolled = await api(rig.app, "POST", "/v1/auth/totp/enroll", { headers: browser(account) });
    const { otpauth_url } = enrolled.json as { otpauth_url: string };
    await api(rig.app, "POST", "/v1/auth/totp/verify", {
      headers: browser(account),
      body: { code: totp_code_at(otpauth_url, started) },
    });
    rig.set_now(started + 120_000);

    const refused = await api(rig.app, "POST", "/v1/auth/totp/disable", { headers: browser(account), body: { code: "000000" } });
    expect(refused.status).toBe(403);
    expect(notices(rig)).toEqual([]);

    const turned_off = await api(rig.app, "POST", "/v1/auth/totp/disable", {
      headers: browser(account),
      body: { code: totp_code_at(otpauth_url, rig.now()) },
    });
    expect(turned_off.status).toBe(200);
    expect(notices(rig).map(({ to, subject }) => ({ to, subject }))).toEqual([
      { to: "twostep@example.com", subject: "Two-step sign-in was turned off" },
    ]);
  });

  it("tells the owner about signing out everywhere but stays quiet about new sessions and computers", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "quiet@example.com");
    await signup(rig, "quiet@example.com");
    await enroll_machine(rig, { cookie: account.cookie }, "desktop");
    expect(notices(rig)).toEqual([]);

    const signed_out = await api(rig.app, "POST", "/v1/sessions/revoke-all", { headers: browser(account) });

    expect(signed_out.status).toBe(200);
    expect(notices(rig).map(({ to, subject }) => ({ to, subject }))).toEqual([
      { to: "quiet@example.com", subject: "You were signed out everywhere" },
    ]);
  });

  it("stops repeating a notice within a day so it cannot flood the inbox, and resumes the next day", async () => {
    const rig = await setup_rig();
    rig.set_now(Date.parse("2027-03-02T10:00:00Z"));
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      statuses.push((await sign_out_everywhere(rig, "flood@example.com")).status);
    }

    expect(statuses).toEqual([200, 200, 200, 200, 200]);
    expect(notices(rig)).toHaveLength(3);

    rig.set_now(Date.parse("2027-03-03T10:00:00Z"));
    await sign_out_everywhere(rig, "flood@example.com");
    expect(notices(rig)).toHaveLength(4);
  });

  it("completes the change and logs the failure when the notice cannot be delivered", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "undelivered@example.com");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    rig.lose_mail();

    const signed_out = await api(rig.app, "POST", "/v1/sessions/revoke-all", { headers: browser(account) });

    expect(signed_out.status).toBe(200);
    expect((await api(rig.app, "GET", "/v1/me", { headers: { cookie: account.cookie } })).status).toBe(401);
    const failures = log.mock.calls.map((args) => args.join(" ")).filter((line) => line.includes("security notice"));
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain(account.account_id);
    expect(failures[0]).toContain("notice=SignedOutEverywhere");
    expect(failures[0]).toContain("outcome=Failed");
    expect(failures[0]).toContain("reason=delivery");
    expect(failures[0]).not.toContain("undelivered@example.com");
    log.mockRestore();
  });
});
