import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  admin,
  api,
  bearer,
  enroll_machine,
  machine_headers,
  new_machine_keys,
  relay_internal,
  setup_rig,
  signup,
  type Account,
  type TestRig,
} from "../helpers/http.ts";

const GIB = 1024 ** 3;
const TIB = 1024 ** 4;

const U64 = Schema.Int.pipe(Schema.nonNegative());
const LegacyTier = Schema.Literal("free", "go", "pro", "ultra");
const released_editor_quota = Schema.decodeUnknownSync(
  Schema.Struct({ plan: LegacyTier, period: Schema.String, bytes_used: U64, bytes_limit: U64 }),
);
const released_editor_account = Schema.decodeUnknownSync(Schema.Struct({ account_id: Schema.String, plan: LegacyTier }));
const released_forge_peer = Schema.decodeUnknownSync(
  Schema.Struct({ account_id: Schema.String, plus: Schema.optionalWith(Schema.Boolean, { default: () => false }) }),
);

const assign = (rig: TestRig, account: string, subscription: unknown, headers: Record<string, string> = admin) =>
  api(rig.app, "POST", "/v1/admin/plan", { headers, body: { account, subscription } });

const quota = async (rig: TestRig, account: Account) =>
  (await api(rig.app, "GET", "/v1/relay/quota", { headers: bearer(account.token) })).json;

const report = (rig: TestRig, account: Account, delta_bytes: number) =>
  api(rig.app, "POST", "/internal/relay/usage", {
    headers: relay_internal,
    body: { accountId: account.account_id, deltaBytes: delta_bytes },
  });

const connect = async (rig: TestRig, account: Account, forge: Awaited<ReturnType<typeof enroll_machine>>) => {
  const channel = await new_machine_keys();
  const issued = await api(rig.app, "POST", "/v1/relay/ticket", {
    headers: bearer(account.token),
    body: { machineId: forge.machine_id, cnfPubX: channel.public_x },
  });
  if (issued.status !== 200) return { issued, admitted: null, peer: null };
  const admitted = await api(rig.app, "POST", "/internal/relay/admit", {
    headers: relay_internal,
    body: {
      ticket: (issued.json as { ticket: string }).ticket,
      accountId: account.account_id,
      machineId: forge.machine_id,
    },
  });
  const body = JSON.stringify({ cnfPubX: channel.public_x });
  const peer = await api(rig.app, "POST", "/v1/relay/peer", {
    headers: await machine_headers(forge.machine_id, forge.keys, "POST", "/v1/relay/peer", body),
    raw_body: body,
  });
  return { issued, admitted, peer };
};

const plans = [
  {
    subscription: { kind: "free" },
    allowance: { kind: "limited", bytes: 10 * GIB },
    remote_desktop: false,
    legacy: { plan: "free", bytes_limit: 10 * GIB },
  },
  {
    subscription: { kind: "plus", extensions: ["adr"] },
    allowance: { kind: "limited", bytes: TIB },
    remote_desktop: true,
    legacy: { plan: "pro", bytes_limit: TIB },
  },
  {
    subscription: { kind: "infinite" },
    allowance: { kind: "limited", bytes: 100 * TIB },
    remote_desktop: true,
    legacy: { plan: "ultra", bytes_limit: 100 * TIB },
  },
  {
    subscription: { kind: "staff" },
    allowance: { kind: "unlimited" },
    remote_desktop: true,
    legacy: { plan: "ultra", bytes_limit: Number.MAX_SAFE_INTEGER },
  },
];

describe("plans", () => {
  it.each(plans)("gives $subscription.kind its allowance and capabilities on every route, readable by released apps", async (plan) => {
    const rig = await setup_rig();
    const account = await signup(rig, "plan@example.invalid");
    const forge = await enroll_machine(rig, { cookie: account.cookie }, "desktop");
    const assigned = await assign(rig, "Plan@Example.invalid", plan.subscription);
    expect(assigned.status).toBe(200);
    expect(assigned.json).toEqual({
      account_id: account.account_id,
      email: "plan@example.invalid",
      subscription: plan.subscription,
      allowance: plan.allowance,
      capabilities: { remote_desktop: plan.remote_desktop },
    });

    const current = { subscription: plan.subscription, allowance: plan.allowance };
    const read = await quota(rig, account);
    expect(read).toMatchObject(current);
    expect(released_editor_quota(read)).toMatchObject(plan.legacy);

    const me = (await api(rig.app, "GET", "/v1/me", { headers: bearer(account.token) })).json;
    expect(me).toMatchObject({ subscription: plan.subscription });
    expect(released_editor_account(me).plan).toBe(plan.legacy.plan);
    const held = await api(rig.app, "GET", "/v1/sessions/accounts", { headers: { cookie: account.cookie } });
    const [signed_in] = (held.json as { accounts: unknown[] }).accounts;
    expect(signed_in).toMatchObject({ subscription: plan.subscription });
    expect(released_editor_account(signed_in).plan).toBe(plan.legacy.plan);

    const { issued, admitted, peer } = await connect(rig, account, forge);
    const ticket_quota = (issued.json as { quota: unknown }).quota;
    expect(ticket_quota).toMatchObject(current);
    expect(released_editor_quota(ticket_quota)).toMatchObject(plan.legacy);
    expect(admitted?.json).toMatchObject({
      allowance: plan.allowance,
      quota_remaining_bytes: plan.legacy.bytes_limit,
    });
    expect(peer?.json).toEqual({
      account_id: account.account_id,
      plus: plan.remote_desktop,
      capabilities: { remote_desktop: plan.remote_desktop },
    });
    expect(released_forge_peer(peer?.json)).toEqual({ account_id: account.account_id, plus: plan.remote_desktop });
  });

  it("keeps connecting Staff past every published limit and still records the traffic", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "staff@example.invalid");
    const forge = await enroll_machine(rig, { cookie: account.cookie }, "desktop");
    await assign(rig, account.account_id, { kind: "staff" });

    const reported = await report(rig, account, 500 * TIB);
    expect(reported.json).toMatchObject({ bytes_used: 500 * TIB, allowance: { kind: "unlimited" } });
    expect((reported.json as { bytes_remaining: number }).bytes_remaining).toBeGreaterThan(0);

    const { issued, admitted } = await connect(rig, account, forge);
    expect(issued.status).toBe(200);
    expect(admitted?.status).toBe(200);
    expect(await quota(rig, account)).toMatchObject({ bytes_used: 500 * TIB });
  });

  it("refuses the same traffic to Infinite and to Staff who returned to Free", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "spent@example.invalid");
    const forge = await enroll_machine(rig, { cookie: account.cookie }, "desktop");
    await assign(rig, account.account_id, { kind: "infinite" });
    await report(rig, account, 100 * TIB);
    expect((await connect(rig, account, forge)).issued.status).toBe(429);
    await assign(rig, account.account_id, { kind: "staff" });
    expect((await connect(rig, account, forge)).issued.status).toBe(200);
    await assign(rig, account.account_id, { kind: "free" });
    expect((await connect(rig, account, forge)).issued.status).toBe(429);
  });
});

describe("assigning a plan", () => {
  it("answers 404 without the operator token, whatever else the caller holds", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "climber@example.invalid");
    const attempts: ReadonlyArray<Record<string, string>> = [
      {},
      bearer(account.token),
      { cookie: account.cookie, origin: "http://test.invalid" },
      relay_internal,
      { "x-admin-token": "" },
      { "x-admin-token": "wrong" },
    ];
    for (const headers of attempts) {
      expect((await assign(rig, account.account_id, { kind: "staff" }, headers)).status).toBe(404);
    }
    expect(await quota(rig, account)).toMatchObject({ subscription: { kind: "free" } });
  });

  it("refuses plan fields smuggled into the routes an account can write to", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "smuggler@example.invalid");
    const claims = { plan: "staff", subscription: { kind: "staff" }, plan_extensions: ["adr"] };
    const writes = [
      ["/v1/account/profile/name", { displayName: "Staff" }],
      ["/v1/account/profile/username", { username: "staff" }],
      ["/v1/auth/magic/request", { email: "smuggler@example.invalid" }],
      ["/v1/auth/signup/start", { email: "fresh@example.invalid" }],
    ] as const;
    for (const [path, body] of writes) {
      const refused = await api(rig.app, "POST", path, { headers: bearer(account.token), body: { ...body, ...claims } });
      expect(refused.status, path).toBe(400);
    }
    expect(await quota(rig, account)).toMatchObject({ subscription: { kind: "free" } });
  });

  it("refuses retired plans, Plus without an extension and unknown accounts", async () => {
    const rig = await setup_rig();
    const account = await signup(rig, "operator@example.invalid");
    for (const subscription of [{ kind: "ultra" }, { kind: "plus" }, { kind: "plus", extensions: [] }, { kind: "plus", extensions: ["mail"] }]) {
      expect((await assign(rig, account.account_id, subscription)).status).toBe(400);
    }
    expect((await assign(rig, "nobody@example.invalid", { kind: "staff" })).status).toBe(404);
    expect(await quota(rig, account)).toMatchObject({ subscription: { kind: "free" } });
  });
});
