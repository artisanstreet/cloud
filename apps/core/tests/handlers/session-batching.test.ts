import { describe, expect, it, vi } from "vitest";
import { api, bearer, setup_rig, signup, type Account, type TestRig } from "../helpers/http.ts";
import { MAX_ACCOUNTS, parse_session_cookie, serialize_session_cookie } from "../../src/http/session-cookie.ts";

const cookie_of = (headers: Headers) => (headers.get("set-cookie") ?? "").split(";")[0]!;
const raw_cookie_value = (cookie_header: string) => cookie_header.replace(/^ast_session=/, "");

const is_session_lookup = (sql: string) => /from\s+sessions\s+s\s+join\s+accounts\s+a/i.test(sql);
const is_touch_session = (sql: string) => /update\s+sessions\s+set\s+last_seen_at/i.test(sql);

async function count_queries<A>(rig: TestRig, fn: () => Promise<A>) {
  const queries: Array<string> = [];
  const spy = vi.spyOn(rig.db, "query").mockImplementation(function (this: unknown, ...args: Parameters<typeof rig.db.query>) {
    queries.push(String(args[0]));
    return spy.getMockImplementation()
      ? (Object.getPrototypeOf(rig.db).query as typeof rig.db.query).apply(this, args)
      : Promise.reject(new Error("unreachable"));
  });
  try {
    const result = await fn();
    return {
      result,
      queries,
      session_lookups: queries.filter(is_session_lookup).length,
      session_touches: queries.filter(is_touch_session).length,
    };
  } finally {
    spy.mockRestore();
  }
}

describe("batched cookie session lookups and request-scoped memoization", () => {
  it("runs exactly 1 session lookup query for an 8-account cookie on read routes", async () => {
    const rig = await setup_rig();
    const accounts: Array<Account> = [];
    for (let i = 0; i < MAX_ACCOUNTS; i++) {
      accounts.push(await signup(rig, `user${i}@example.com`));
    }
    const cookie = `ast_session=${serialize_session_cookie(accounts.map((a) => a.token))}`;

    const me_default = await count_queries(rig, () =>
      api(rig.app, "GET", "/v1/me", { headers: { cookie } }),
    );
    expect(me_default.result.status).toBe(200);
    expect(me_default.result.json).toMatchObject({ email: "user0@example.com" });
    expect(me_default.session_lookups).toBe(1);
    expect(me_default.session_touches).toBe(1);

    const me_last = await count_queries(rig, () =>
      api(rig.app, "GET", "/v1/me", {
        headers: { cookie, "x-ast-account": accounts[MAX_ACCOUNTS - 1]!.account_id },
      }),
    );
    expect(me_last.result.status).toBe(200);
    expect(me_last.result.json).toMatchObject({ email: `user${MAX_ACCOUNTS - 1}@example.com` });
    expect(me_last.session_lookups).toBe(1);
    expect(me_last.session_touches).toBe(1);

    const listed = await count_queries(rig, () =>
      api(rig.app, "GET", "/v1/sessions/accounts", { headers: { cookie } }),
    );
    expect(listed.result.status).toBe(200);
    expect((listed.result.json as { accounts: Array<{ email: string }> }).accounts.map((a) => a.email)).toEqual(
      accounts.map((_, i) => `user${i}@example.com`),
    );
    expect(listed.session_lookups).toBe(1);
    expect(listed.session_touches).toBe(0);
  });

  it("triggers 0 session lookup queries for empty or malformed ast_session cookies", async () => {
    const rig = await setup_rig();

    const header_cases: Array<Record<string, string>> = [
      {},
      { cookie: "ast_session=" },
      { cookie: "ast_session=invalid..not_a_token.%E0%A4%A" },
    ];
    for (const headers of header_cases) {
      const listed = await count_queries(rig, () =>
        api(rig.app, "GET", "/v1/sessions/accounts", { headers }),
      );
      expect(listed.result.status).toBe(200);
      expect(listed.result.json).toEqual({ accounts: [] });
      expect(listed.session_lookups).toBe(0);

      const me = await count_queries(rig, () =>
        api(rig.app, "GET", "/v1/me", { headers }),
      );
      expect(me.result.status).toBe(401);
      expect(me.session_lookups).toBe(0);
    }
  });

  it("runs 1 session lookup and at most 1 touch on revoke, revoke-all, and account disable with 8 tokens", async () => {
    const rig = await setup_rig();
    const accounts: Array<Account> = [];
    for (let i = 0; i < MAX_ACCOUNTS; i++) {
      accounts.push(await signup(rig, `mut${i}@example.com`));
    }
    const full_cookie = `ast_session=${serialize_session_cookie(accounts.map((a) => a.token))}`;

    // 1. POST /v1/sessions/current/revoke
    const logout = await count_queries(rig, () =>
      api(rig.app, "POST", "/v1/sessions/current/revoke", {
        headers: {
          cookie: full_cookie,
          origin: "http://localhost",
          "x-ast-account": accounts[0]!.account_id,
        },
        body: {},
      }),
    );
    expect(logout.result.status).toBe(200);
    expect(logout.session_lookups).toBe(1);
    expect(logout.session_touches).toBeLessThanOrEqual(1);
    expect(parse_session_cookie(raw_cookie_value(cookie_of(logout.result.headers)))).toEqual(
      accounts.slice(1).map((a) => a.token),
    );

    // Replace account 0 with a fresh session so we test revoke-all with 8 tokens again
    const fresh0 = await signup(rig, "mut0@example.com");
    const cookie_for_revoke_all = `ast_session=${serialize_session_cookie([
      fresh0.token,
      ...accounts.slice(1).map((a) => a.token),
    ])}`;

    // 2. POST /v1/sessions/revoke-all
    const revoke_all = await count_queries(rig, () =>
      api(rig.app, "POST", "/v1/sessions/revoke-all", {
        headers: {
          cookie: cookie_for_revoke_all,
          origin: "http://localhost",
          "x-ast-account": accounts[1]!.account_id,
        },
        body: {},
      }),
    );
    expect(revoke_all.result.status).toBe(200);
    expect(revoke_all.session_lookups).toBe(1);
    expect(revoke_all.session_touches).toBeLessThanOrEqual(1);
    expect(parse_session_cookie(raw_cookie_value(cookie_of(revoke_all.result.headers)))).toEqual([
      fresh0.token,
      ...accounts.slice(2).map((a) => a.token),
    ]);

    // Replace account 1 with a fresh session so we test account disable with 8 tokens again
    const fresh1 = await signup(rig, "mut1@example.com");
    const cookie_for_disable = `ast_session=${serialize_session_cookie([
      fresh0.token,
      fresh1.token,
      ...accounts.slice(2).map((a) => a.token),
    ])}`;

    // 3. POST /v1/account/disable
    const disable = await count_queries(rig, () =>
      api(rig.app, "POST", "/v1/account/disable", {
        headers: {
          cookie: cookie_for_disable,
          origin: "http://localhost",
          "x-ast-account": accounts[2]!.account_id,
        },
        body: {},
      }),
    );
    expect(disable.result.status).toBe(200);
    expect(disable.session_lookups).toBe(1);
    expect(disable.session_touches).toBeLessThanOrEqual(1);
    expect(parse_session_cookie(raw_cookie_value(cookie_of(disable.result.headers)))).toEqual([
      fresh0.token,
      fresh1.token,
      ...accounts.slice(3).map((a) => a.token),
    ]);
  });

  it("drops revoked, expired, disabled, and deleted tokens while preserving cookie order", async () => {
    const rig = await setup_rig();
    const revoked_acct = await signup(rig, "revoked@example.com");
    const expired_acct = await signup(rig, "expired@example.com");
    const valid_first = await signup(rig, "valid1@example.com");
    const disabled_acct = await signup(rig, "disabled@example.com");
    const deleted_acct = await signup(rig, "deleted@example.com");
    const valid_second = await signup(rig, "valid2@example.com");

    await rig.db.query("update sessions set revoked_at = now() where account_id = $1", [revoked_acct.account_id]);
    await rig.db.query("update sessions set expires_at = $1 where account_id = $2", [
      new Date(rig.now() - 1000).toISOString(),
      expired_acct.account_id,
    ]);
    await rig.db.query("update accounts set disabled_at = now() where id = $1", [disabled_acct.account_id]);
    await rig.db.query("update accounts set deleted_at = now() where id = $1", [deleted_acct.account_id]);

    const mixed_cookie = `ast_session=${serialize_session_cookie([
      revoked_acct.token,
      expired_acct.token,
      valid_first.token,
      disabled_acct.token,
      deleted_acct.token,
      valid_second.token,
    ])}`;

    const listed = await count_queries(rig, () =>
      api(rig.app, "GET", "/v1/sessions/accounts", { headers: { cookie: mixed_cookie } }),
    );
    expect(listed.result.status).toBe(200);
    expect((listed.result.json as { accounts: Array<{ email: string }> }).accounts.map((a) => a.email)).toEqual([
      "valid1@example.com",
      "valid2@example.com",
    ]);
    expect(listed.session_lookups).toBe(1);

    const me = await count_queries(rig, () =>
      api(rig.app, "GET", "/v1/me", { headers: { cookie: mixed_cookie } }),
    );
    expect(me.result.status).toBe(200);
    expect(me.result.json).toMatchObject({ email: "valid1@example.com" });
    expect(me.session_lookups).toBe(1);

    // Sign-in completion prepends the new account and drops invalid tokens in one lookup
    const req = await api(rig.app, "POST", "/v1/auth/magic/request", { body: { email: "newbie@example.com" } });
    const { request_id, request_secret } = req.json as { request_id: string; request_secret: string };
    await api(rig.app, "POST", "/v1/auth/magic/consume", { body: { token: rig.token_for_email("newbie@example.com") } });
    const finalize = await count_queries(rig, () =>
      api(rig.app, "POST", "/v1/auth/magic/finalize", {
        headers: { cookie: mixed_cookie },
        body: { requestId: request_id, requestSecret: request_secret },
      }),
    );
    expect(finalize.result.status).toBe(200);
    expect(finalize.session_lookups).toBe(1);
    const updated_tokens = parse_session_cookie(raw_cookie_value(cookie_of(finalize.result.headers)));
    expect(updated_tokens).toHaveLength(3);
    expect(updated_tokens.slice(1)).toEqual([valid_first.token, valid_second.token]);
  });

  it("scopes memoization strictly to one request and keeps bearer auth unchanged", async () => {
    const rig = await setup_rig();
    const acct = await signup(rig, "scoped@example.com");

    const first = await count_queries(rig, () =>
      api(rig.app, "GET", "/v1/me", { headers: { cookie: acct.cookie } }),
    );
    expect(first.result.status).toBe(200);
    expect(first.session_lookups).toBe(1);

    await rig.db.query("update sessions set revoked_at = now() where account_id = $1", [acct.account_id]);

    const second = await count_queries(rig, () =>
      api(rig.app, "GET", "/v1/me", { headers: { cookie: acct.cookie } }),
    );
    expect(second.result.status).toBe(401);
    expect(second.session_lookups).toBe(1);

    const fresh = await signup(rig, "bearer@example.com");
    const bearer_me = await count_queries(rig, () =>
      api(rig.app, "GET", "/v1/me", { headers: bearer(fresh.token) }),
    );
    expect(bearer_me.result.status).toBe(200);
    expect(bearer_me.result.json).toMatchObject({ email: "bearer@example.com" });
    expect(bearer_me.session_lookups).toBe(1);
  });
});
