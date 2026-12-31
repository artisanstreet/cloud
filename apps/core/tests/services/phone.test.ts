import { Effect } from "effect-next";
import { expect, it } from "vitest";
import { api as passwords } from "@artisanstreet/passwords/api";
import { Crypto } from "@artisanstreet/passwords";
import { phone_message, phone_recovery_hash } from "@artisanstreet/passwords/protocol";
import { api, bearer, setup_rig, signup, type TestRig } from "../helpers/http.ts";
import { fake_provider, provider_profile } from "../helpers/oauth.ts";

const prepare = async (rig: TestRig, email: string) => {
  const owner = await signup(rig, email);
  const remote = passwords("http://test.invalid", (url, init) => {
    const request = new Request(url, init);
    if (init.credentials === "include")
      request.headers.set("authorization", "Bearer " + owner.token);
    return rig.app.fetch(request);
  });
  const user = await Effect.runPromise(Crypto.create_identity);
  const key = await Effect.runPromise(Crypto.create_identity);
  const recovery = "AST-PHONE-" + (await Effect.runPromise(Crypto.token));
  const account = await Effect.runPromise(remote.account);
  let device = await Effect.runPromise(remote.enroll(user, account, "Android"));
  const replace_phone = async () => {
    device = await Effect.runPromise(remote.enroll(user, account, "Android"));
    return device;
  };
  const browser = await Effect.runPromise(remote.enroll(user, account, "Web browser"));
  const phone = () => Effect.runPromise(remote.phone(device));
  const review = async () => {
    const { challenge } = await phone();
    if (!challenge) throw new Error("No pending approval");
    const signature = await Effect.runPromise(Crypto.sign(key, "phone", phone_message(challenge)));
    const approve = () =>
      Effect.runPromise(
        remote.phone_answer(
          device,
          challenge.id,
          signature,
          challenge.action === "enable" ? key.profile : null,
        ),
      );
    return { challenge, signature, approve };
  };
  const enroll = async () => {
    const setup = await Effect.runPromise(
      remote.phone_setup({
        device: device.device,
        action: "enable",
        recovery_hash: phone_recovery_hash(recovery),
      }),
    );
    const { challenge, approve } = await review();
    expect(challenge.id).toEqual(setup.id);
    expect((await Effect.runPromise(remote.phone(browser))).challenge).toBeNull();
    await approve();
    expect((await Effect.runPromise(remote.phone_progress(setup.id))).state).toBe("approved");
  };
  const start = async () => {
    const response = await api(rig.app, "POST", "/v1/auth/magic/request", { body: { email } });
    expect(response.status, response.text).toBe(200);
    const { request_id: id, request_secret: secret } = response.json as {
      request_id: string;
      request_secret: string;
    };
    return {
      confirm: () =>
        api(rig.app, "POST", "/v1/auth/magic/consume", {
          body: { token: rig.token_for_email(email) },
        }),
      check: () =>
        api(rig.app, "POST", "/v1/auth/phone", {
          body: { id, secret },
          headers: { "user-agent": "Chrome/133 Linux", "cf-ipcountry": "NO" },
        }),
      finalize: (fields: Record<string, string> = {}) =>
        api(rig.app, "POST", "/v1/auth/magic/finalize", {
          body: { requestId: id, requestSecret: secret, ...fields },
        }),
    };
  };
  return {
    owner,
    remote,
    user,
    device,
    browser,
    recovery,
    phone,
    review,
    enroll,
    start,
    replace_phone,
  };
};

it("binds biometric approval to one confirmed email flow, one hardware-held key and one device", async () => {
  const rig = await setup_rig();
  const { owner, remote, user, device, browser, phone, review, enroll, start } = await prepare(
    rig,
    "approve@example.net",
  );
  await enroll();
  expect((await phone()).device).toEqual(device.device);
  expect(
    await Effect.runPromise(Effect.flip(remote.revoke(browser, device.device))),
  ).toHaveProperty("_tag");
  const old_session = await api(rig.app, "POST", "/v1/auth/totp/enroll", {
    headers: bearer(owner.token),
  });
  expect(old_session.status).toBe(403);
  const login = await start();
  expect((await login.check()).status).toBe(403);
  expect((await login.confirm()).json).toMatchObject({ totp_required: true });
  expect((await login.finalize()).status).toBe(403);
  const state = await login.check();
  expect(state.status, state.text).toBe(200);
  const { challenge, signature, approve } = await review();
  expect((await login.check()).json).toEqual(state.json);
  expect(challenge).toMatchObject({ action: "email", country: "NO" });
  const incorrect = await Effect.runPromise(Crypto.sign(user, "phone", phone_message(challenge)));
  expect(
    await Effect.runPromise(
      Effect.flip(remote.phone_answer(device, challenge.id, incorrect, null)),
    ),
  ).toHaveProperty("_tag", "Denied");
  expect(
    await Effect.runPromise(
      Effect.flip(remote.phone_answer(browser, challenge.id, signature, null)),
    ),
  ).toHaveProperty("_tag", "Invalid");
  const proof = { phoneApproval: challenge.id };
  expect((await login.finalize(proof)).status).toBe(403);
  await approve();
  expect(
    await Effect.runPromise(
      Effect.flip(remote.phone_answer(device, challenge.id, signature, null)),
    ),
  ).toHaveProperty("_tag", "Invalid");
  const another = await start();
  await another.confirm();
  expect((await another.finalize(proof)).status).toBe(403);
  const ok = await login.finalize(proof);
  expect(ok.status, ok.text).toBe(200);
  expect(ok.json).toMatchObject({ account_id: owner.account_id, totp_verified: true });
  expect((await login.finalize(proof)).status).not.toBe(200);
  await rig.db.close();
});

it("expires pending prompts, handles declines and permits one phone reset only after email confirmation", async () => {
  const rig = await setup_rig();
  const { remote, device, recovery, review, enroll, start, phone, replace_phone } = await prepare(
    rig,
    "recovery@example.net",
  );
  await enroll();
  const denied = await start();
  await denied.confirm();
  await denied.check();
  const challenge = (await review()).challenge;
  await Effect.runPromise(remote.phone_answer(device, challenge.id, null, null));
  expect((await denied.check()).json).toMatchObject({ active: { state: "declined" } });
  expect((await denied.finalize({ phoneApproval: challenge.id })).status).toBe(403);
  const stale = await start();
  await stale.confirm();
  await stale.check();
  const { signature, challenge: expired } = await review();
  rig.set_now(rig.now() + 300001);
  expect(
    await Effect.runPromise(Effect.flip(remote.phone_answer(device, expired.id, signature, null))),
  ).toHaveProperty("_tag", "Invalid");
  const login = await start();
  expect((await login.finalize({ recoveryCode: recovery })).status).toBe(403);
  await login.confirm();
  expect((await login.finalize({ recoveryCode: recovery + "wrong" })).status).toBe(403);
  const turned_off = () => rig.mail.filter((mail) => mail.subject === "Two-step sign-in was turned off");
  expect(turned_off()).toHaveLength(0);
  expect((await login.finalize({ recoveryCode: recovery })).status).toBe(200);
  expect(turned_off().map((mail) => mail.to)).toEqual(["recovery@example.net"]);
  expect(await Effect.runPromise(Effect.flip(remote.status(device)))).toHaveProperty(
    "_tag",
    "Disconnected",
  );
  const replacement = await replace_phone();
  expect((await phone()).device).toBeNull();
  const fresh = "AST-PHONE-" + (await Effect.runPromise(Crypto.token));
  await Effect.runPromise(
    remote.phone_setup({
      device: replacement.device,
      action: "enable",
      recovery_hash: phone_recovery_hash(fresh),
    }),
  );
  await (await review()).approve();
  const next = await start();
  await next.confirm();
  expect((await next.finalize({ recoveryCode: recovery })).status).toBe(403);
  await Effect.runPromise(remote.phone_setup({ device: replacement.device, action: "disable" }));
  await (await review()).approve();
  expect((await phone()).device).toBeNull();
  expect(turned_off()).toHaveLength(2);
  await rig.db.close();
});

it("requests a phone challenge only after provider verification and never across OAuth flows", async () => {
  const fake = fake_provider();
  const rig = await setup_rig({ oauth: fake.client });
  const { owner, enroll, review } = await prepare(rig, "ada@example.com");
  const flow = async (link = false) => {
    const response = await api(
      rig.app,
      "POST",
      link ? "/v1/account/sign-in-methods/link" : "/v1/auth/oauth/start",
      {
        headers: link ? bearer(owner.token) : {},
        body: { provider: "github" },
      },
    );
    expect(response.status, response.text).toBe(200);
    const {
      flow_id: id,
      flow_secret: secret,
      authorize_url,
    } = response.json as { flow_id: string; flow_secret: string; authorize_url: string };
    const { code, state } = fake.approve(authorize_url, provider_profile());
    const fields = { flowId: id, flowSecret: secret };
    return {
      callback: () =>
        api(rig.app, "POST", "/v1/auth/oauth/callback", { body: { ...fields, code, state } }),
      check: () => api(rig.app, "POST", "/v1/auth/phone", { body: { id, secret } }),
      finish: (phoneApproval: string) =>
        api(rig.app, "POST", "/v1/auth/oauth/second-factor", {
          body: { ...fields, phoneApproval },
        }),
    };
  };
  expect((await (await flow(true)).callback()).json).toMatchObject({ outcome: "linked" });
  await enroll();
  const login = await flow();
  expect((await login.check()).status).toBe(401);
  expect((await login.callback()).json).toMatchObject({ outcome: "second_factor_required" });
  expect((await login.check()).status).toBe(200);
  const { challenge, approve } = await review();
  expect(challenge.action).toEqual("github");
  await approve();
  const other = await flow();
  await other.callback();
  expect((await other.finish(challenge.id)).status).toBe(403);
  expect((await login.finish(challenge.id)).status).toBe(200);
  expect((await login.finish(challenge.id)).status).not.toBe(200);
  await rig.db.close();
});
