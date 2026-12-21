import { describe, expect, it } from "vitest";
import type { MagicFinalizeResp, PasskeyOptionsResp, PasskeyRegisterOptionsResp, SignupStartResp } from "../../src/contracts/v1.ts";
import { new_authenticator } from "../helpers/authenticator.ts";
import { api, setup_rig, signup, type ApiResponse, type TestRig } from "../helpers/http.ts";

const post = (rig: TestRig, operation: string, body: unknown) =>
  api(rig.app, "POST", "/v1/auth/signup/" + operation, { body });

const ok = <T>(response: ApiResponse) => {
  expect(response.status, response.text).toBe(200);
  return response.json as T;
};

const start = async (rig: TestRig, email: string) => {
  const { request_id } = ok<typeof SignupStartResp.Type>(await post(rig, "start", { email }));
  const mail = rig.mail.at(-1)!;
  expect(mail.to).toBe(email.toLowerCase());
  const code = mail.text.match(/\b\d{6}\b/)?.[0];
  expect(code).toBeDefined();
  expect(mail.text).not.toContain("token=");
  return { request_id, code, display_name: "  Ada Lovelace  " };
};

const begin = async (rig: TestRig, email: string) => {
  const input = await start(rig, email);
  const options = ok<typeof PasskeyRegisterOptionsResp.Type>(await post(rig, "options", input));
  const key = await new_authenticator();
  const answer = { request_id: options.request_id, username: "ada", credential: key.create(options) };
  return { input, options, key, answer };
};

describe("passkey signup", () => {
  it("creates a usable account, with no reusable email credential or replayable request", async () => {
    const rig = await setup_rig();
    const email = "Ada@Example.com";
    const { key, input, answer, options } = await begin(rig, email);
    expect(options.user).toMatchObject({ display_name: "Ada Lovelace", name: "ada@example.com" });
    expect((await post(rig, "options", input)).status).toBe(410);
    const created = await post(rig, "finish", answer);
    const session = ok<typeof MagicFinalizeResp.Type>(created);
    expect(session.totp_verified).toBe(true);
    const cookie = created.headers.get("set-cookie")!.split(";")[0]!;
    const get = (path: string) => api(rig.app, "GET", "/v1/account/" + path, { headers: { cookie } });
    expect(ok(await get("profile"))).toMatchObject({ username: "ada", display_name: "Ada Lovelace" });
    expect(ok(await get("sign-in-methods"))).toMatchObject({ legacy_email: false, methods: [] });
    expect((await post(rig, "finish", answer)).status).toBe(410);
    ok(await api(rig.app, "POST", "/v1/auth/magic/request", { body: { email } }));
    expect(rig.mail.at(-1)!.text).not.toContain("token=");
    const prompt = ok<typeof PasskeyOptionsResp.Type>(await api(rig.app, "POST", "/v1/auth/passkey/options", { body: {} }));
    const signed_in = await api(rig.app, "POST", "/v1/auth/passkey/finish", {
      body: { request_id: prompt.request_id, credential: await key.get(prompt) },
    });
    expect(ok(signed_in)).toMatchObject({ account_id: session.account_id, totp_verified: true });
  });

  it("requires control of the address before revealing an existing account and never signs it in", async () => {
    const rig = await setup_rig();
    const email = "existing@example.com";
    await signup(rig, email);
    const input = await start(rig, email);
    const wrong = input.code === "000000" ? "111111" : "000000";
    expect((await post(rig, "options", { ...input, code: wrong })).status).toBe(401);
    const collision = await post(rig, "options", input);
    expect(collision.status).toBe(409);
    expect(collision.headers.get("set-cookie")).toBeNull();
    expect((await post(rig, "options", input)).status).toBe(410);
  });

  it("bounds guesses per code and expires each stage separately", async () => {
    const rig = await setup_rig();
    const email = "grace@example.com";
    const input = await start(rig, email);
    const wrong = input.code === "111111" ? "222222" : "111111";
    for (let i = 0; i < 5; i++) {
      expect((await post(rig, "options", { ...input, code: wrong })).status).toBe(401);
    }
    expect((await post(rig, "options", input)).status).toBe(410);
    const late = await start(rig, email);
    rig.set_now(rig.now() + 900_000);
    expect((await post(rig, "options", late)).status).toBe(410);
    const { answer } = await begin(rig, email);
    rig.set_now(rig.now() + 300_000);
    expect((await post(rig, "finish", answer)).status).toBe(410);
    const fresh = await begin(rig, email);
    ok(await post(rig, "finish", fresh.answer));
  });

  it("consumes an invalid ceremony and leaves no account or session", async () => {
    const rig = await setup_rig();
    const email = "lin@example.com";
    const { answer, options, key } = await begin(rig, email);
    const failed = await post(rig, "finish", { ...answer, credential: key.create(options, { user_verified: false }) });
    expect(failed.status).toBe(400);
    expect(failed.headers.get("set-cookie")).toBeNull();
    expect((await post(rig, "finish", answer)).status).toBe(410);
    const retry = await begin(rig, email);
    ok(await post(rig, "finish", retry.answer));
  });

  it("never attaches a passkey to an account created between verification and registration", async () => {
    const rig = await setup_rig();
    const email = "simultaneous@example.com";
    const first = await begin(rig, email);
    const second = await begin(rig, email);
    ok(await post(rig, "finish", first.answer));
    const taken = await post(rig, "finish", { ...second.answer, username: "visitor" });
    expect(taken.status).toBe(403);
    expect(taken.headers.get("set-cookie")).toBeNull();
    const prompt = ok<typeof PasskeyOptionsResp.Type>(await api(rig.app, "POST", "/v1/auth/passkey/options", { body: {} }));
    const rejected = await api(rig.app, "POST", "/v1/auth/passkey/finish", {
      body: { request_id: prompt.request_id, credential: await second.key.get(prompt) },
    });
    expect(rejected.status).toBe(404);
    expect(rejected.json).toMatchObject({ error: { code: "not_found" } });
    expect(rejected.headers.get("set-cookie")).toBeNull();
  });

  it("allows a different username after a race without requiring a second passkey", async () => {
    const rig = await setup_rig();
    const { answer } = await begin(rig, "alice@example.com");
    const { request_id } = await start(rig, "another@example.com");
    const check = () => post(rig, "username", { request_id, username: "ada" });
    expect(ok(await check())).toEqual({ available: true });
    const second = await begin(rig, "bob@example.com");
    ok(await post(rig, "finish", answer));
    expect(ok(await check())).toEqual({ available: false });
    const collision = await post(rig, "finish", second.answer);
    expect(collision.status).toBe(409);
    expect(collision.headers.get("set-cookie")).toBeNull();
    ok(await post(rig, "finish", { ...second.answer, username: "bob" }));
    expect((await post(rig, "finish", second.answer)).status).toBe(410);
  });
});
