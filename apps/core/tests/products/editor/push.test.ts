import { afterEach as after_each, describe, expect, it, vi } from "vitest";
import {
  exportPKCS8 as export_pkcs8,
  generateKeyPair as generate_key_pair,
  jwtVerify as verify,
} from "jose";
import * as C from "../../../src/contracts/editor/push.ts";
import { base64url_encode, random_bytes } from "../../../src/crypto.ts";
import {
  api,
  bearer,
  enroll_machine,
  machine_headers,
  setup_rig,
  signup,
  type Account,
  type TestRig,
} from "../../helpers/http.ts";

const path = "/v1/editor/push";
const machine_path = path + "/notify";
const changed = { kind: "Question", thread: "thread-1" };
const enable = (rig: TestRig, owner: Account, body: unknown) =>
  api(rig.app, "POST", path, { headers: bearer(owner.token), body });
const forge = async (rig: TestRig, owner: Account) => {
  const { keys, machine_id } = await enroll_machine(rig, owner, "desktop");
  const notify = async (body: unknown = changed) => {
    const raw_body = JSON.stringify(body);
    const headers = await machine_headers(machine_id, keys, "POST", machine_path, raw_body);
    return api(rig.app, "POST", machine_path, { headers, raw_body });
  };
  const revoke = () =>
    api(rig.app, "POST", "/v1/machines/" + machine_id + "/revoke", {
      headers: bearer(owner.token),
    });
  const status = async () => {
    const check = path + "/status";
    const headers = await machine_headers(machine_id, keys, "POST", check, "{}");
    return api(rig.app, "POST", check, { headers, raw_body: "{}" });
  };
  return { notify, machine_id, revoke, status };
};

const apple = async () => {
  const { publicKey: key, privateKey: signing_key } = await generate_key_pair("ES256", {
    extractable: true,
  });
  const rig = await setup_rig({
    vars: {
      APPLE_TEAM_ID: "TESTTEAMID",
      EDITOR_APNS_KEY_ID: "EXAMPLEKEY",
      EDITOR_APNS_PRIVATE_KEY: await export_pkcs8(signing_key),
    },
  });
  const owner = await signup(rig, "editor@example.org");
  const computer = await forge(rig, owner);
  return { key, rig, owner, computer };
};

const endpoint = "https://fcm.googleapis.com/fcm/send/example";
const point = async () => {
  const keys = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ]);
  const public_key = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const private_key = await crypto.subtle.exportKey("jwk", keys.privateKey);
  return { point: base64url_encode(public_key), secret: private_key.d! };
};

const device = C.Apple.make({ environment: "sandbox", token: "12".repeat(32) });

after_each(() => vi.unstubAllGlobals());

describe("Editor push delivery", () => {
  it("routes only signed alerts from a live computer to its own account and signs the alert for Apple", async () => {
    const { rig, key, owner, computer } = await apple();
    const other = await signup(rig, "another@example.org");
    const stranger = await forge(rig, other);
    const post = vi.fn<typeof fetch>().mockImplementation(async () => new Response(""));
    vi.stubGlobal("fetch", post);
    expect((await api(rig.app, "GET", path)).status).toBe(401);
    expect((await api(rig.app, "GET", path, { headers: bearer(owner.token) })).json).toEqual({
      apple: true,
      web_key: null,
    });
    expect((await computer.status()).json).toEqual({ enabled: false });
    expect((await enable(rig, owner, device)).status).toBe(200);
    expect((await computer.status()).json).toEqual({ enabled: true });
    expect((await enable(rig, other, { ...device, token: "ab".repeat(32) })).status).toBe(200);
    expect(
      (await api(rig.app, "POST", machine_path, { headers: bearer(owner.token), body: changed }))
        .status,
    ).toBe(401);
    expect((await stranger.notify({ ...changed, account_id: owner.account_id })).status).toBe(400);
    expect((await computer.notify({ ...changed, title: "never send a prompt" })).status).toBe(400);
    expect(post).not.toHaveBeenCalled();
    expect((await computer.notify()).status).toBe(200);
    expect(post).toHaveBeenCalledTimes(1);
    const [url, init] = post.mock.calls[0]!;
    expect(url).toBe("https://api.sandbox.push.apple.com/3/device/" + device.token);
    const headers = new Headers(init?.headers);
    const token = headers.get("authorization")!.replace(/^bearer /, "");
    const jwt = await verify(token, key, { issuer: "TESTTEAMID", algorithms: ["ES256"] });
    expect(jwt.protectedHeader.kid).toBe("EXAMPLEKEY");
    expect(headers.get("apns-topic")).toBe("com.artisanstreet.editor");
    expect(headers.get("apns-push-type")).toBe("alert");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      aps: {
        alert: { title: "Artisan Editor", body: "An agent needs your answer." },
        "thread-id": computer.machine_id + "|" + changed.thread,
      },
    });
    expect((await computer.revoke()).status).toBe(200);
    expect((await computer.status()).status).toBeGreaterThanOrEqual(400);
    expect((await computer.notify()).status).toBeGreaterThanOrEqual(400);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("moves a phone once on sign-in, respects notification preferences and drops revoked sessions", async () => {
    const { rig, owner, computer } = await apple();
    const next = await signup(rig, "next@example.org");
    const new_forge = await forge(rig, next);
    const post = vi.fn<typeof fetch>().mockImplementation(async () => new Response(""));
    vi.stubGlobal("fetch", post);
    expect((await enable(rig, owner, device)).status).toBe(200);
    expect((await enable(rig, next, device)).status).toBe(200);
    expect((await computer.notify()).status).toBe(200);
    expect(post).not.toHaveBeenCalled();
    expect((await new_forge.notify()).status).toBe(200);
    expect(post).toHaveBeenCalledTimes(1);
    expect((await enable(rig, next, C.Disable.make({}))).status).toBe(200);
    expect((await new_forge.notify()).status).toBe(200);
    expect((await enable(rig, next, device)).status).toBe(200);
    expect(
      (await api(rig.app, "POST", "/v1/sessions/current/revoke", { headers: bearer(next.token) }))
        .status,
    ).toBe(200);
    expect((await new_forge.notify()).status).toBe(200);
    expect((await new_forge.status()).json).toEqual({ enabled: false });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("retires invalid registrations but keeps a replacement installed during an in-flight alert", async () => {
    const { rig, owner, computer } = await apple();
    const replacement = { ...device, token: "34".repeat(32) };
    const post = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(async () => {
        expect((await enable(rig, owner, replacement)).status).toBe(200);
        return new Response("", { status: 410 });
      })
      .mockImplementationOnce(async () => new Response("", { status: 503 }))
      .mockImplementationOnce(async () =>
        Response.json({ reason: "BadDeviceToken" }, { status: 400 }),
      );
    vi.stubGlobal("fetch", post);
    expect((await enable(rig, owner, device)).status).toBe(200);
    expect((await computer.notify()).status).toBe(200);
    expect((await computer.notify()).status).toBe(503);
    expect(String(post.mock.calls[1]![0])).toContain(replacement.token);
    expect((await computer.notify()).status).toBe(200);
    expect((await computer.notify()).status).toBe(200);
    expect(post).toHaveBeenCalledTimes(3);
  });

  it("refuses arbitrary destinations and uses an encrypted Web Push request with a signed VAPID token", async () => {
    const vapid = await point();
    const rig = await setup_rig({
      vars: {
        EDITOR_VAPID_PUBLIC_KEY: vapid.point,
        EDITOR_VAPID_PRIVATE_KEY: vapid.secret,
        EDITOR_VAPID_SUBJECT: "mailto:support@example.org",
      },
    });
    const owner = await signup(rig, "browser@example.org");
    const computer = await forge(rig, owner);
    const browser = C.Web.make({
      endpoint,
      p256dh: (await point()).point,
      auth: base64url_encode(random_bytes(16)),
    });
    const post = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => new Response("", { status: 410 }));
    vi.stubGlobal("fetch", post);
    for (const address of [
      "http://localhost/",
      "https://web.push.apple.com@127.0.0.1/a",
      "https://web.push.apple.com.example.org/a",
      "https://fcm.googleapis.com/admin",
    ]) {
      expect((await enable(rig, owner, { ...browser, endpoint: address })).status).toBe(400);
    }
    expect((await enable(rig, owner, { ...browser, p256dh: "A".repeat(87) })).status).toBe(400);
    expect((await enable(rig, owner, browser)).status).toBe(200);
    expect((await computer.notify()).status).toBe(200);
    const [url, init] = post.mock.calls[0]!;
    expect(url).toBe(endpoint);
    expect(init?.redirect).toBe("error");
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toContain("vapid t=");
    expect(headers.get("content-encoding")).toBe("aes128gcm");
    expect(new TextDecoder().decode(init?.body as Uint8Array)).not.toContain(changed.thread);
    expect((await computer.notify()).status).toBe(200);
    expect(post).toHaveBeenCalledTimes(1);
  });
});
