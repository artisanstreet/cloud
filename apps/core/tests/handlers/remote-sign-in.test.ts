import { describe, expect, it } from "vitest";
import { sha256 } from "@noble/hashes/sha2.js";
import { randomBytes as random_bytes, utf8ToBytes as utf8_to_bytes } from "@noble/hashes/utils.js";
import { api, b64url, setup_rig, signup, totp_code_at, type TestRig } from "../helpers/http.ts";

const new_pkce = () => {
  const verifier = b64url(random_bytes(32));
  return { verifier, challenge: b64url(sha256(utf8_to_bytes(verifier))) };
};

const browser = (cookie: string) => ({ cookie, origin: "http://localhost" });

const cookie_of = (headers: Headers) => (headers.get("set-cookie") ?? "").split(";")[0]!;

const approve = (rig: TestRig, cookie: string, challenge: string) =>
  api(rig.app, "POST", "/v1/auth/remote/approve", { headers: browser(cookie), body: { challenge } });

const redeem = (rig: TestRig, verifier: string) =>
  api(rig.app, "POST", "/v1/auth/remote/redeem", { headers: { "user-agent": "ae/1.0" }, body: { verifier } });

const invalid_sign_in = { error: { code: "unauthorized", message: "invalid or expired sign-in" } };

describe("sign-in approved from another device", () => {
  it("keeps the waiting device pending until a signed-in browser approves, then signs it in once", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "terminal@example.com");
    const pkce = new_pkce();

    const waiting = await redeem(rig, pkce.verifier);
    expect(waiting.status).toBe(200);
    expect(waiting.json).toEqual({ outcome: "pending" });
    expect(waiting.headers.get("set-cookie")).toBeNull();

    const approved = await approve(rig, account.cookie, pkce.challenge);
    expect(approved.status).toBe(200);
    expect(Date.parse((approved.json as { expires_at: string }).expires_at) - rig.now()).toBe(120_000);

    const stranger = await redeem(rig, new_pkce().verifier);
    expect(stranger.json).toEqual({ outcome: "pending" });

    const signed_in = await redeem(rig, pkce.verifier);
    expect(signed_in.status).toBe(200);
    expect(signed_in.json).toMatchObject({ outcome: "signed_in", account_id: account.account_id });
    const terminal_cookie = cookie_of(signed_in.headers);
    expect(terminal_cookie).toMatch(/^ast_session=/);
    expect(terminal_cookie).not.toBe(account.cookie);
    const me = await api(rig.app, "GET", "/v1/me", { headers: { cookie: terminal_cookie } });
    expect(me.json).toMatchObject({ account_id: account.account_id, email: "terminal@example.com" });

    const again = await redeem(rig, pkce.verifier);
    expect(again.status).toBe(401);
    expect(again.json).toMatchObject(invalid_sign_in);

    const activity = await api(rig.app, "GET", "/v1/activity", { headers: { cookie: terminal_cookie } });
    const kinds = (activity.json as { events: Array<{ kind: string }> }).events.map((event) => event.kind);
    expect(kinds).toEqual(expect.arrayContaining(["login.remote_approved", "login.remote"]));
  });

  it("refuses an approval that expired before the device collected it", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "late@example.com");
    const pkce = new_pkce();
    const approved = await approve(rig, account.cookie, pkce.challenge);
    rig.set_now(Date.parse((approved.json as { expires_at: string }).expires_at));

    const late = await redeem(rig, pkce.verifier);
    expect(late.status).toBe(401);
    expect(late.json).toMatchObject(invalid_sign_in);

    const renewed = await approve(rig, account.cookie, pkce.challenge);
    expect(renewed.status).toBe(200);
    expect((await redeem(rig, pkce.verifier)).json).toMatchObject({ outcome: "signed_in" });
  });

  it("signs the device in to whichever account approved last, and never after it was used", async () => {
    const rig = await setup_rig();
    const first = await signup(rig, "first@example.com");
    const second = await signup(rig, "second@example.com");
    const pkce = new_pkce();
    expect((await approve(rig, first.cookie, pkce.challenge)).status).toBe(200);
    expect((await approve(rig, second.cookie, pkce.challenge)).status).toBe(200);

    const signed_in = await redeem(rig, pkce.verifier);
    expect(signed_in.json).toMatchObject({ outcome: "signed_in", account_id: second.account_id });

    const reused = await approve(rig, first.cookie, pkce.challenge);
    expect(reused.status).toBe(401);
    expect(reused.json).toMatchObject(invalid_sign_in);
  });

  it("refuses an approval whose account was disabled before the device collected it", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "gone@example.com");
    const pkce = new_pkce();
    await approve(rig, account.cookie, pkce.challenge);
    const disabled = await api(rig.app, "POST", "/v1/account/disable", { headers: browser(account.cookie), body: {} });
    expect(disabled.status).toBe(200);

    const redeemed = await redeem(rig, pkce.verifier);
    expect(redeemed.status).toBe(401);
    expect(redeemed.json).toMatchObject(invalid_sign_in);
  });

  it("approves only from a cookie session on an allowed origin", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "origin@example.com");
    const { challenge } = new_pkce();

    const anonymous = await api(rig.app, "POST", "/v1/auth/remote/approve", {
      headers: { origin: "http://localhost" },
      body: { challenge } });
    expect(anonymous.status).toBe(401);

    const foreign = await api(rig.app, "POST", "/v1/auth/remote/approve", {
      headers: { cookie: account.cookie, origin: "https://evil.test" },
      body: { challenge } });
    expect(foreign.status).toBe(403);
  });

  it("never approves from a session that skipped the account's second factor", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "totp@example.com");
    const enrolled = await api(rig.app, "POST", "/v1/auth/totp/enroll", { headers: browser(account.cookie) });
    const { otpauth_url } = enrolled.json as { otpauth_url: string };
    const verified = await api(rig.app, "POST", "/v1/auth/totp/verify", {
      headers: browser(account.cookie),
      body: { code: totp_code_at(otpauth_url, rig.now()) } });
    expect(verified.status).toBe(200);
    const pkce = new_pkce();

    const unverified = await approve(rig, account.cookie, pkce.challenge);
    expect(unverified.status).toBe(403);
    expect((await redeem(rig, pkce.verifier)).json).toEqual({ outcome: "pending" });
  });

  it("decodes approve and redeem requests strictly", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "strict@example.com");
    const pkce = new_pkce();
    const bad_approvals = [{}, { challenge: pkce.challenge.slice(1) }, { challenge: pkce.challenge, account_id: "x" }];
    for (const body of bad_approvals) {
      const res = await api(rig.app, "POST", "/v1/auth/remote/approve", { headers: browser(account.cookie), body });
      expect(res.status).toBe(400);
    }
    const bad_redeems = [{}, { verifier: `${pkce.verifier}A` }, { verifier: pkce.verifier, code: "x" }];
    for (const body of bad_redeems) {
      const res = await api(rig.app, "POST", "/v1/auth/remote/redeem", { body });
      expect(res.status).toBe(400);
    }
  });
});
