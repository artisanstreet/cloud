import { createHash as create_hash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { api, bearer, enroll_machine, machine_headers, setup_rig, signup, type Account, type TestRig } from "../../../helpers/http.ts";

const verifier = "v".repeat(64);
const challenge = create_hash("sha256").update(verifier).digest("base64url");
const callback = "https://chatgpt.com/connector_platform_oauth_redirect";
const resource = "https://editor.test.invalid/mcp";
const form_type = { "content-type": "application/x-www-form-urlencoded" };

interface Delivered {
  readonly machine: string;
  readonly token: string | null;
  readonly body: { readonly connection: string; readonly message: { readonly id?: number } };
}

interface Tokens {
  readonly access_token: string;
  readonly refresh_token: string;
}

let rig: TestRig;
let ada: Account;
let delivered: Array<Delivered>;
let answers: Map<string, () => Response>;

beforeEach(async () => {
  delivered = [];
  answers = new Map();
  rig = await setup_rig({
    vars: { EDITOR_PUBLIC_BASE_URL: "https://editor.test.invalid", SITE_PUBLIC_BASE_URL: "https://site.test.invalid" },
    relay_fetcher: {
      fetch: async (input, init) => {
        const machine = new URL(String(input)).pathname.split("/").at(-1)!;
        const body = JSON.parse(String(init?.body)) as Delivered["body"];
        delivered.push({ machine, token: new Headers(init?.headers).get("x-relay-internal-token"), body });
        return answers.get(machine)?.() ?? Response.json({ error: "forge offline" }, { status: 503 });
      },
    },
  });
  ada = await signup(rig, "ada@example.com");
});

afterEach(() => rig.db.close());

const register = async (redirect_uris: ReadonlyArray<string> = [callback]) => {
  const res = await api(rig.app, "POST", "/oauth/register", {
    body: { client_name: "ChatGPT", redirect_uris, token_endpoint_auth_method: "none" },
  });
  return { status: res.status, client_id: (res.json as { client_id: string }).client_id };
};

const request_of = (client_id: string, overrides: Record<string, string> = {}) => ({
  response_type: "code",
  client_id,
  redirect_uri: callback,
  code_challenge: challenge,
  code_challenge_method: "S256",
  resource,
  state: "opaque state",
  ...overrides,
});

const approve = async (client_id: string, overrides: Record<string, string> = {}, who = ada) => {
  const res = await api(rig.app, "POST", "/v1/connections/approve", {
    headers: bearer(who.token),
    body: request_of(client_id, overrides),
  });
  expect(res.status).toBe(200);
  return new URL((res.json as { redirect_url: string }).redirect_url);
};

const exchange = (fields: Record<string, string>) =>
  api(rig.app, "POST", "/oauth/token", { headers: form_type, raw_body: new URLSearchParams(fields).toString() });

const redeem = (client_id: string, code: string, overrides: Record<string, string> = {}) =>
  exchange({ grant_type: "authorization_code", client_id, code, redirect_uri: callback, code_verifier: verifier, resource, ...overrides });

const connect = async () => {
  const { client_id } = await register();
  const code = (await approve(client_id)).searchParams.get("code")!;
  return { client_id, tokens: (await redeem(client_id, code)).json as Tokens };
};

const call = (token: string, message: unknown = { jsonrpc: "2.0", id: 7, method: "tools/list" }) =>
  api(rig.app, "POST", "/v1/mcp", { headers: bearer(token), body: message });

const connections = async () =>
  ((await api(rig.app, "GET", "/v1/connections", { headers: bearer(ada.token) })).json as {
    connections: Array<{ id: string; name: string; last_used_at: string | null }>;
  }).connections;

describe("connecting an app to the Editor", () => {
  it("leads an unauthenticated client from the MCP address to a sign-in that works", async () => {
    const refused = await api(rig.app, "POST", "/v1/mcp", { body: { jsonrpc: "2.0", id: 1, method: "initialize" } });
    expect(refused.status).toBe(401);
    expect(refused.headers.get("www-authenticate")).toContain(
      'resource_metadata="https://editor.test.invalid/.well-known/oauth-protected-resource/mcp"',
    );
    const described = (await api(rig.app, "GET", "/v1/mcp/resource")).json as {
      resource: string;
      authorization_servers: Array<string>;
    };
    const server = (await api(rig.app, "GET", "/.well-known/oauth-authorization-server")).json as { issuer: string };
    expect(described.resource).toBe(resource);
    expect(described.authorization_servers).toEqual([server.issuer]);

    const { client_id } = await register();
    const back = await approve(client_id);
    expect(`${back.origin}${back.pathname}`).toBe(callback);
    expect(back.searchParams.get("state")).toBe("opaque state");
    expect(back.searchParams.get("iss")).toBe(server.issuer);
    const tokens = await redeem(client_id, back.searchParams.get("code")!);
    expect(tokens.status).toBe(200);
    expect(await connections()).toMatchObject([{ name: "ChatGPT", last_used_at: null }]);
  });

  it("shows who is asking and sends a refusal back to the app", async () => {
    const { client_id } = await register();
    const seen = await api(rig.app, "POST", "/v1/connections/preview", {
      headers: bearer(ada.token),
      body: request_of(client_id),
    });
    const preview = seen.json as { name: string; destination: string; decline_url: string };
    expect(preview).toMatchObject({ name: "ChatGPT", destination: "chatgpt.com" });
    const declined = new URL(preview.decline_url).searchParams;
    expect(Object.fromEntries(declined)).toEqual({ error: "access_denied", state: "opaque state", iss: "http://test.invalid" });
  });

  it("never sends a code to an address the app didn't register or for another server", async () => {
    const { client_id } = await register();
    const refused: ReadonlyArray<Record<string, string>> = [
      { redirect_uri: "https://evil.invalid/callback" },
      { redirect_uri: `${callback}/more` },
      { resource: "https://other.invalid/mcp" },
    ];
    for (const overrides of refused) {
      const res = await api(rig.app, "POST", "/v1/connections/approve", {
        headers: bearer(ada.token),
        body: request_of(client_id, overrides),
      });
      expect(res.status, JSON.stringify(overrides)).toBe(400);
    }
    expect((await register(["http://evil.invalid/callback"])).status).toBe(400);
    expect((await register(["javascript:alert(1)"])).status).toBe(400);
  });

  it("lets a terminal client return to whichever loopback port it got", async () => {
    const { client_id } = await register(["http://127.0.0.1:4000/callback"]);
    const back = await approve(client_id, { redirect_uri: "http://127.0.0.1:51234/callback" });
    expect(back.host).toBe("127.0.0.1:51234");
    const wrong_path = await api(rig.app, "POST", "/v1/connections/approve", {
      headers: bearer(ada.token),
      body: request_of(client_id, { redirect_uri: "http://127.0.0.1:51234/other" }),
    });
    expect(wrong_path.status).toBe(400);
  });

  it("redeems a code once, only for the app and verifier it was made for", async () => {
    const { client_id } = await register();
    const other = await register();
    const code = (await approve(client_id)).searchParams.get("code")!;
    const invalid = { error: "invalid_grant" };
    expect((await redeem(client_id, code, { code_verifier: "w".repeat(64) })).json).toMatchObject(invalid);
    expect((await redeem(other.client_id, code)).json).toMatchObject(invalid);
    expect((await redeem(client_id, code)).status).toBe(200);
    expect((await redeem(client_id, code)).json).toMatchObject(invalid);
    const late = (await approve(client_id)).searchParams.get("code")!;
    rig.set_now(rig.now() + 61_000);
    expect((await redeem(client_id, late)).json).toMatchObject(invalid);
  });

  it("keeps an app signed in by refreshing and retires the replaced refresh token", async () => {
    const { client_id, tokens } = await connect();
    const machine = await enroll_machine(rig, ada, "Desk");
    answers.set(machine.machine_id, () => Response.json({ reply: { ok: true } }));
    rig.set_now(rig.now() + 61 * 60_000);
    expect((await call(tokens.access_token)).status).toBe(401);
    const refresh = (refresh_token: string) => exchange({ grant_type: "refresh_token", client_id, refresh_token });
    const renewed = (await refresh(tokens.refresh_token)).json as Tokens;
    expect((await call(renewed.access_token)).json).toEqual({ ok: true });
    rig.set_now(rig.now() + 61_000);
    expect((await refresh(tokens.refresh_token)).json).toMatchObject({ error: "invalid_grant" });
    expect((await refresh(renewed.refresh_token)).status).toBe(200);
    expect(await connections()).toHaveLength(1);
  });

  it("stops a disconnected app at once", async () => {
    const { client_id, tokens } = await connect();
    const [connection] = await connections();
    const bob = await signup(rig, "bob@example.com");
    const revoke = (who: Account) =>
      api(rig.app, "POST", `/v1/connections/${connection!.id}/revoke`, { headers: bearer(who.token), body: {} });
    expect((await revoke(bob)).status).toBe(404);
    expect((await revoke(ada)).status).toBe(200);
    expect((await call(tokens.access_token)).status).toBe(401);
    expect(
      (await exchange({ grant_type: "refresh_token", client_id, refresh_token: tokens.refresh_token })).json,
    ).toMatchObject({ error: "invalid_grant" });
  });
});

describe("passing MCP messages to a computer", () => {
  it("skips computers that are offline or too old and names the app to the one that answers", async () => {
    const { tokens } = await connect();
    const [connection] = await connections();
    const offline = await enroll_machine(rig, ada, "Laptop");
    const old = await enroll_machine(rig, ada, "Old");
    const desk = await enroll_machine(rig, ada, "Desk");
    answers.set(old.machine_id, () => Response.json({ error: "old" }, { status: 501 }));
    answers.set(desk.machine_id, () => Response.json({ reply: { jsonrpc: "2.0", id: 7, result: { tools: [] } } }));
    const answer = await call(tokens.access_token);
    expect(answer.json).toEqual({ jsonrpc: "2.0", id: 7, result: { tools: [] } });
    const last = delivered.at(-1)!;
    expect(last).toMatchObject({ machine: desk.machine_id, token: "test-relay-internal-token" });
    expect(last.body).toEqual({ connection: connection!.id, message: { jsonrpc: "2.0", id: 7, method: "tools/list" } });
    expect(new Set(delivered.map(({ machine }) => machine)).size).toBe(delivered.length);
    expect(offline.machine_id).not.toBe(desk.machine_id);
  });

  it("never repeats a call on a second computer once one may have run it", async () => {
    const { tokens } = await connect();
    for (const label of ["Desk", "Laptop"]) {
      const { machine_id } = await enroll_machine(rig, ada, label);
      answers.set(machine_id, () => Response.json({ error: "timed out" }, { status: 504 }));
    }
    const answer = await call(tokens.access_token);
    expect(answer.json).toMatchObject({ id: 7, error: { code: -32000 } });
    expect(delivered).toHaveLength(1);
  });

  it("explains an unreachable account to a request and accepts a notification quietly", async () => {
    const { tokens } = await connect();
    const machine = await enroll_machine(rig, ada, "Desk");
    expect(JSON.stringify((await call(tokens.access_token)).json)).toContain("None of your computers is online");
    answers.set(machine.machine_id, () => Response.json({ reply: null }));
    const note = await call(tokens.access_token, { jsonrpc: "2.0", method: "notifications/initialized" });
    expect(note).toMatchObject({ status: 202, text: "" });
  });

  it("confirms a connection only to computers on the same account", async () => {
    await connect();
    const [connection] = await connections();
    const bob = await signup(rig, "bob@example.com");
    const confirm = async (who: Account) => {
      const { machine_id, keys } = await enroll_machine(rig, who, "Desk");
      const path = "/v1/connections/confirm";
      const raw_body = JSON.stringify({ connection: connection!.id });
      return api(rig.app, "POST", path, { headers: await machine_headers(machine_id, keys, "POST", path, raw_body), raw_body });
    };
    expect((await confirm(ada)).json).toMatchObject({ account_id: ada.account_id, name: "ChatGPT" });
    expect((await confirm(bob)).status).toBe(403);
  });
});
