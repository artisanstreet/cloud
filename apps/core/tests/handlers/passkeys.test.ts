import { describe, expect, it } from "vitest";
import { new_authenticator, type Authenticator, type CeremonyOverrides } from "../helpers/authenticator.ts";
import { admin, api, bearer, setup_rig, signup, totp_code_at, type Account, type ApiResponse, type TestRig } from "../helpers/http.ts";

interface RequestOptions {
  request_id: string;
  challenge: string;
  rp_id: string;
  expires_at: string;
}
interface CreationOptions extends RequestOptions {
  rp_name: string;
  user: { id: string; name: string; display_name: string };
  exclude: string[];
}
interface PasskeyJson {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
}

const post = (rig: TestRig, path: string, body: unknown, account?: Account) =>
  api(rig.app, "POST", path, { body, headers: account ? bearer(account.token) : {} });

async function ok<A>(response: Promise<ApiResponse>): Promise<A> {
  const { status, json, text } = await response;
  expect(status, text).toBe(200);
  return json as A;
}

const refusal = ({ status, json }: ApiResponse) => [status, (json as { error?: { code: string } }).error?.code];

const start_sign_in = (rig: TestRig) => ok<RequestOptions>(post(rig, "/v1/auth/passkey/options", {}));

const start_adding = (rig: TestRig, account: Account, body: object = {}) =>
  ok<CreationOptions>(post(rig, "/v1/account/passkeys/options", body, account));

async function add(
  rig: TestRig,
  account: Account,
  authenticator: Authenticator,
  overrides: CeremonyOverrides = {},
) {
  const options = await start_adding(rig, account);
  return post(
    rig,
    "/v1/account/passkeys",
    { request_id: options.request_id, name: "iPhone", credential: authenticator.create(options, overrides) },
    account,
  );
}

async function added(rig: TestRig, account: Account, overrides: CeremonyOverrides = {}) {
  const authenticator = await new_authenticator();
  const { passkey } = await ok<{ passkey: PasskeyJson }>(add(rig, account, authenticator, overrides));
  return { authenticator, passkey };
}

async function sign_in(rig: TestRig, authenticator: Authenticator, overrides: CeremonyOverrides = {}) {
  const options = await start_sign_in(rig);
  return post(rig, "/v1/auth/passkey/finish", {
    request_id: options.request_id,
    credential: await authenticator.get(options, overrides) });
}

const listed = async (rig: TestRig, account: Account) =>
  (await ok<{ passkeys: PasskeyJson[] }>(api(rig.app, "GET", "/v1/account/passkeys", { headers: bearer(account.token) })))
    .passkeys;

const token_of = (response: ApiResponse) =>
  decodeURIComponent((response.headers.get("set-cookie") ?? "").split(";")[0]!.split("=")[1]!);

async function enroll_totp(rig: TestRig, account: Account) {
  const { otpauth_url } = await ok<{ otpauth_url: string }>(post(rig, "/v1/auth/totp/enroll", {}, account));
  await ok(post(rig, "/v1/auth/totp/verify", { code: totp_code_at(otpauth_url, rig.now()) }, account));
  return otpauth_url;
}

describe("adding a passkey and signing in with it", () => {
  it.each(["ES256", "EdDSA"] as const)("opens a second-factor session with %s", async (algorithm) => {
    const rig = await setup_rig();
    rig.set_now(Math.floor(rig.now() / 1000) * 1000 + 123);
    const account = await signup(rig, "ada@example.com");
    const authenticator = await new_authenticator(algorithm);
    const { passkey } = await ok<{ passkey: PasskeyJson }>(add(rig, account, authenticator));
    expect(passkey).toMatchObject({ name: "iPhone", last_used_at: null });

    const signed_in = await sign_in(rig, authenticator);
    expect(signed_in.status, signed_in.text).toBe(200);
    expect(signed_in.json).toEqual({
      session_id: expect.stringMatching(/^sess_/),
      account_id: account.account_id,
      expires_at: expect.any(String),
      totp_verified: true });
    const session = { ...account, token: token_of(signed_in) };
    expect(await listed(rig, session)).toEqual([{ ...passkey, last_used_at: new Date(rig.now()).toISOString() }]);

    const activity = await ok<{ events: Array<{ kind: string }> }>(
      api(rig.app, "GET", "/v1/activity", { headers: bearer(session.token) }),
    );
    expect(activity.events.map((event) => event.kind)).toEqual(expect.arrayContaining(["passkey.added", "login.passkey"]));
  });

  it("keeps one user handle per account and lists its credentials to exclude", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "ada@example.com");
    const other = await signup(rig, "bob@example.com");
    const first = await start_adding(rig, account);
    const { authenticator } = await added(rig, account);
    const second = await start_adding(rig, account);
    expect(second.user).toEqual({ id: first.user.id, name: "ada@example.com", display_name: "ada@example.com" });
    expect(second.exclude).toEqual([authenticator.id]);
    const theirs = await start_adding(rig, other);
    expect(theirs.exclude).toEqual([]);
    expect(theirs.user.id).not.toBe(first.user.id);
  });

  it("accepts an attestation it cannot verify without trusting it", async () => {
    const rig = await setup_rig();
    const { authenticator } = await added(rig, await signup(rig, "ada@example.com"), { format: "packed" });
    expect((await sign_in(rig, authenticator)).status).toBe(200);
  });

  it("registers a credential only once, across accounts", async () => {
    const rig = await setup_rig();
    const { authenticator } = await added(rig, await signup(rig, "ada@example.com"));
    const copied = await add(rig, await signup(rig, "bob@example.com"), authenticator);
    expect(refusal(copied)).toEqual([409, "conflict"]);
  });

  it("uses the configured relying party and origins", async () => {
    const rig = await setup_rig({
      vars: { CORE_PASSKEY_RP_ID: "artisan.test", CORE_PASSKEY_ORIGINS: "https://artisan.test, https://editor.artisan.test" } });
    const { authenticator } = await added(rig, await signup(rig, "ada@example.com"), { origin: "https://editor.artisan.test" });
    expect((await start_sign_in(rig)).rp_id).toBe("artisan.test");
    expect((await sign_in(rig, authenticator)).status).toBe(200);
  });
});

describe("refused ceremonies", () => {
  const forged: ReadonlyArray<readonly [string, CeremonyOverrides]> = [
    ["origin", { origin: "https://evil.example" }],
    ["relying party", { rp_id: "evil.example" }],
    ["user verification", { user_verified: false }],
    ["user presence", { user_present: false }],
    ["ceremony type", { type: "webauthn.other" }],
    ["challenge", { challenge: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" }],
  ];

  it.each(forged)("refuses a wrong %s", async (_name, overrides) => {
    const rig = await setup_rig();
    const account = await signup(rig, "ada@example.com");
    expect(refusal(await add(rig, account, await new_authenticator(), overrides))).toEqual([400, "bad_request"]);
    const { authenticator } = await added(rig, account);
    const refused = await sign_in(rig, authenticator, overrides);
    expect(refusal(refused)).toEqual([401, "unauthorized"]);
    expect(refused.headers.get("set-cookie")).toBeNull();
  });

  it("refuses another key's signature and another account's user handle", async () => {
    const rig = await setup_rig();
    const { authenticator } = await added(rig, await signup(rig, "ada@example.com"));
    const { authenticator: other } = await added(rig, await signup(rig, "bob@example.com"));
    const options = await start_sign_in(rig);
    const credential = { ...(await authenticator.get(options)), signature: (await other.get(options)).signature };
    expect(refusal(await post(rig, "/v1/auth/passkey/finish", { request_id: options.request_id, credential }))).toEqual([
      401,
      "unauthorized",
    ]);
    const { user_handle } = await other.get(options);
    expect(refusal(await sign_in(rig, authenticator, { user_handle }))).toEqual([401, "unauthorized"]);
  });

  it("refuses a sign count that does not advance", async () => {
    const rig = await setup_rig();
    const { authenticator } = await added(rig, await signup(rig, "ada@example.com"), { sign_count: 5 });
    expect((await sign_in(rig, authenticator, { sign_count: 6 })).status).toBe(200);
    for (const sign_count of [6, 5, 0]) {
      expect(refusal(await sign_in(rig, authenticator, { sign_count }))).toEqual([401, "unauthorized"]);
    }
    expect((await sign_in(rig, authenticator, { sign_count: 7 })).status).toBe(200);
  });

  it("uses each request once, even when verification fails", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "ada@example.com");
    const { authenticator } = await added(rig, account);
    const options = await start_sign_in(rig);
    const finish = async (overrides?: CeremonyOverrides) =>
      post(rig, "/v1/auth/passkey/finish", {
        request_id: options.request_id,
        credential: await authenticator.get(options, overrides) });
    expect((await finish()).status).toBe(200);
    expect(refusal(await finish())).toEqual([410, "gone"]);

    const second = await start_sign_in(rig);
    const burned = { request_id: second.request_id, credential: await authenticator.get(second, { user_verified: false }) };
    expect((await post(rig, "/v1/auth/passkey/finish", burned)).status).toBe(401);
    const retried = { request_id: second.request_id, credential: await authenticator.get(second) };
    expect(refusal(await post(rig, "/v1/auth/passkey/finish", retried))).toEqual([410, "gone"]);

    const creation = await start_adding(rig, account);
    const fresh = await new_authenticator();
    const body = { request_id: creation.request_id, name: "iPad", credential: fresh.create(creation) };
    expect((await post(rig, "/v1/account/passkeys", body, account)).status).toBe(200);
    expect(refusal(await post(rig, "/v1/account/passkeys", body, account))).toEqual([410, "gone"]);
  });

  it("expires requests after five minutes", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "ada@example.com");
    const { authenticator } = await added(rig, account);
    const options = await start_sign_in(rig);
    const creation = await start_adding(rig, account);
    const fresh = await new_authenticator();
    expect(Date.parse(options.expires_at) - rig.now()).toBe(300_000);
    rig.set_now(rig.now() + 300_000);
    const late = { request_id: options.request_id, credential: await authenticator.get(options) };
    expect(refusal(await post(rig, "/v1/auth/passkey/finish", late))).toEqual([410, "gone"]);
    const late_creation = { request_id: creation.request_id, name: "iPad", credential: fresh.create(creation) };
    expect(refusal(await post(rig, "/v1/account/passkeys", late_creation, account))).toEqual([410, "gone"]);
    rig.set_now(rig.now() + 1);
    expect((await api(rig.app, "POST", "/v1/admin/janitor", { headers: admin })).json).toMatchObject({
      pruned_passkey_requests: 2 });
  });

  it("keeps a request bound to the ceremony and account that started it", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "ada@example.com");
    const other = await signup(rig, "bob@example.com");
    const { authenticator } = await added(rig, account);
    const creation = await start_adding(rig, account);
    const fresh = await new_authenticator();
    const body = { request_id: creation.request_id, name: "iPad", credential: fresh.create(creation) };
    expect(refusal(await post(rig, "/v1/account/passkeys", body, other))).toEqual([410, "gone"]);
    const crossed = { request_id: creation.request_id, credential: await authenticator.get(creation) };
    expect(refusal(await post(rig, "/v1/auth/passkey/finish", crossed))).toEqual([410, "gone"]);
    expect((await post(rig, "/v1/account/passkeys", body, account)).status).toBe(200);
  });

  it("limits sign-in starts from one address", async () => {
    const rig = await setup_rig();
    const start = (ip: string) =>
      api(rig.app, "POST", "/v1/auth/passkey/options", { body: {}, headers: { "x-forwarded-for": ip } });
    for (let attempt = 0; attempt < 30; attempt++) expect((await start("203.0.113.7")).status).toBe(200);
    expect(refusal(await start("203.0.113.7"))).toEqual([429, "rate_limited"]);
    expect((await start("203.0.113.8")).status).toBe(200);
  });
});

describe("migrating email accounts", () => {
  it("retires approved and future links when the first passkey is saved", async () => {
    const rig = await setup_rig();
    const email = "owner@example.com";
    const account = await signup(rig, email);
    const { request_id, request_secret } = await ok<{ request_id: string; request_secret: string }>(
      post(rig, "/v1/auth/magic/request", { email }),
    );
    await ok(post(rig, "/v1/auth/magic/consume", { token: rig.token_for_email(email) }));
    const methods = () => ok(api(rig.app, "GET", "/v1/account/sign-in-methods", { headers: bearer(account.token) }));
    expect(await methods()).toMatchObject({ legacy_email: true, methods: [{ kind: "email" }] });
    const { authenticator } = await added(rig, account);
    expect(await methods()).toMatchObject({ legacy_email: false, methods: [] });
    const finish = await post(rig, "/v1/auth/magic/finalize", { requestId: request_id, requestSecret: request_secret });
    expect(refusal(finish)).toEqual([403, "forbidden"]);
    expect(finish.headers.get("set-cookie")).toBeNull();
    expect(refusal(await post(rig, "/v1/account/sign-in-methods/email", {}, account))).toEqual([403, "forbidden"]);
    await ok(post(rig, "/v1/auth/magic/request", { email }));
    expect(new URL(rig.mail.at(-1)!.confirm_url).searchParams.has("token")).toBe(false);
    expect((await sign_in(rig, authenticator)).status).toBe(200);
  });
});

describe("revoking passkeys", () => {
  it("belongs to the owner and stops the passkey from signing in", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "ada@example.com");
    const other = await signup(rig, "bob@example.com");
    const { authenticator, passkey } = await added(rig, account);
    const path = `/v1/account/passkeys/${passkey.id}/revoke`;

    expect(await listed(rig, other)).toEqual([]);
    expect(refusal(await post(rig, path, {}, other))).toEqual([404, "not_found"]);
    expect((await sign_in(rig, authenticator)).status).toBe(200);

    expect(refusal(await post(rig, path, {}, account))).toEqual([409, "conflict"]);
    const backup = await added(rig, account);
    expect(await ok(post(rig, path, {}, account))).toEqual({ revoked: true });
    expect(rig.mail.at(-1)).toMatchObject({ subject: "A sign-in method was removed" });
    expect(rig.mail.at(-1)!.text).toContain("A passkey can no longer be used");
    expect(refusal(await post(rig, path, {}, account))).toEqual([404, "not_found"]);
    expect(await listed(rig, account)).toEqual([backup.passkey]);
    expect((await sign_in(rig, backup.authenticator)).status).toBe(200);
    expect(refusal(await sign_in(rig, authenticator))).toEqual([404, "not_found"]);
  });

  it("needs a session, and an allowed origin when the session is a cookie", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "ada@example.com");
    expect((await post(rig, "/v1/account/passkeys/options", {})).status).toBe(401);
    expect((await api(rig.app, "GET", "/v1/account/passkeys")).status).toBe(401);
    const foreign = await api(rig.app, "POST", "/v1/account/passkeys/options", {
      headers: { cookie: account.cookie, origin: "https://evil.example" },
      body: {} });
    expect(foreign.status).toBe(403);
  });
});

describe("second factor", () => {
  it("asks a TOTP account for a code to add or revoke, never to sign in", async () => {
    const rig = await setup_rig();
    const T0 = Math.floor(rig.now() / 30_000) * 30_000;
    rig.set_now(T0);
    const account = await signup(rig, "ada@example.com");
    await added(rig, account);
    const otpauth_url = await enroll_totp(rig, account);
    const options_path = "/v1/account/passkeys/options";
    expect(refusal(await post(rig, options_path, {}, account))).toEqual([403, "forbidden"]);

    rig.set_now(T0 + 60_000);
    const options = await start_adding(rig, account, { totp_code: totp_code_at(otpauth_url, rig.now()) });
    const authenticator = await new_authenticator();
    const { passkey } = await ok<{ passkey: PasskeyJson }>(
      post(
        rig,
        "/v1/account/passkeys",
        { request_id: options.request_id, name: "iPhone", credential: authenticator.create(options) },
        account,
      ),
    );
    expect((await sign_in(rig, authenticator)).json).toMatchObject({ account_id: account.account_id, totp_verified: true });

    const path = `/v1/account/passkeys/${passkey.id}/revoke`;
    expect(refusal(await post(rig, path, {}, account))).toEqual([403, "forbidden"]);
    rig.set_now(T0 + 120_000);
    expect((await post(rig, path, { totp_code: totp_code_at(otpauth_url, rig.now()) }, account)).status).toBe(200);
  });
});

describe("account lifecycle", () => {
  it("allows a passkey-only owner to reactivate a suspended account with a verified sign-in", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "ada@example.com");
    const { authenticator } = await added(rig, account);
    expect((await post(rig, "/v1/account/disable", {}, account)).status).toBe(200);
    const opened = await sign_in(rig, authenticator);
    expect(opened.status, opened.text).toBe(200);
    expect(opened.json).toMatchObject({ account_id: account.account_id });
  });

  it("cancels a pending deletion on sign-in, and a completed deletion removes every passkey", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "ada@example.com");
    const { authenticator } = await added(rig, account);
    const request_deletion = () => post(rig, "/v1/account/deletion/request", {}, account);
    expect((await request_deletion()).status).toBe(200);
    const session = { ...account, token: token_of(await sign_in(rig, authenticator)) };
    const status = await api(rig.app, "GET", "/v1/account/deletion", { headers: bearer(session.token) });
    expect(status.json).toMatchObject({ status: "cancelled" });

    expect((await request_deletion()).status).toBe(200);
    await start_adding(rig, account);
    rig.set_now(rig.now() + 31 * 24 * 60 * 60 * 1000);
    const janitor = await api(rig.app, "POST", "/v1/admin/janitor", { headers: admin });
    expect(janitor.json).toMatchObject({ purged_accounts: [account.account_id] });
    expect(refusal(await sign_in(rig, authenticator))).toEqual([404, "not_found"]);
    const left = await rig.db.query("select id from passkeys");
    expect(left.rows).toEqual([]);
  });
});
