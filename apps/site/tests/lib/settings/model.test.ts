import { Option } from "effect";
import { describe, expect, it } from "vitest";
import {
  allowance_label,
  Deletion,
  deletion_of,
  link_notice_of,
  live_machines,
  live_sessions,
  machine_detail,
  session_detail,
  session_title,
  credentials_of,
  MethodRow,
  Notice,
  plan_detail,
  plan_name,
  usage_detail,
} from "../../../src/lib/settings/model.ts";

const session = (
  id: string,
  created_at: string,
  overrides: { revoked_at?: string; expires_at?: string } = {},
) => ({
  id: `sess_${id}` as never,
  is_current: false,
  device_name: "",
  browser: null,
  device: null,
  country_code: null,
  last_seen_at: null,
  totp_verified_at: null,
  created_at,
  expires_at: overrides.expires_at ?? "2026-12-01T00:00:00Z",
  revoked_at: overrides.revoked_at ?? null,
});

describe("session descriptions", () => {
  it("formats known details and falls back when metadata is missing", () => {
    const base = session("one", "2026-10-01T12:00:00Z");
    const now = Date.parse("2026-10-31T12:00:00Z");
    expect(
      session_title({ ...base, browser: "Safari", device: "iPhone", country_code: "US" }),
    ).toBe("Safari on iPhone 🇺🇸");
    expect(session_title(base)).toBe("Browser");
    expect(session_detail({ ...base, last_seen_at: "2026-10-31T11:29:00Z" }, now)).toBe(
      "Active 31 minutes ago",
    );
    expect(session_detail({ ...base, last_seen_at: "2026-10-31T11:59:40Z" }, now)).toBe(
      "Active just now",
    );
    expect(session_detail(base, now)).toBe("Signed in October 1, 2026");
  });
});

describe("computers", () => {
  const machine = (
    id: string,
    created_at: string,
    overrides: { revoked_at?: string; last_seen_at?: string } = {},
  ) => ({
    id: `mch_${id}`,
    public_key: { kty: "OKP" as const, crv: "Ed25519" as const, x: "A".repeat(43) },
    ml_dsa_key: null,
    label: id,
    created_at,
    revoked_at: overrides.revoked_at ?? null,
    last_seen_at: overrides.last_seen_at ?? null,
    endpoints: [],
    endpoints_at: null,
  });

  it("lists only computers that are still on the account, newest first", () => {
    const live = live_machines([
      machine("old", "2026-09-01T12:00:00Z"),
      machine("removed", "2026-10-20T12:00:00Z", { revoked_at: "2026-10-21T12:00:00Z" }),
      machine("new", "2026-10-30T12:00:00Z"),
    ]);
    expect(live.map((found) => found.id)).toEqual(["mch_new", "mch_old"]);
  });

  it("says when a computer was last seen, or when it was added if it never connected", () => {
    const now = Date.parse("2026-10-31T12:00:00Z");
    expect(
      machine_detail(
        machine("seen", "2026-09-01T12:00:00Z", { last_seen_at: "2026-10-29T12:00:00Z" }),
        now,
      ),
    ).toBe("Last seen 2 days ago");
    expect(machine_detail(machine("quiet", "2026-09-01T12:00:00Z"), now)).toBe(
      "Added September 1, 2026",
    );
  });
});

describe("credentials_of", () => {
  it("lists every method in a fixed order and only lets you remove one while another remains", () => {
    const single = credentials_of(
      {
        email: "ada@example.com",
        methods: [{ kind: "github", created_at: "2026-10-01T00:00:00Z" }],
      },
      [],
    );
    expect(single.rows).toEqual([
      MethodRow.Retired({ kind: "email" }),
      MethodRow.Unlinked({ kind: "google" }),
      MethodRow.Linked({ kind: "github", since: "2026-10-01T00:00:00Z", removable: false }),
    ]);

    const both = credentials_of(
      {
        email: "ada@example.com",
        methods: [
          { kind: "github", created_at: "2026-10-01T00:00:00Z" },
          { kind: "email", created_at: "2026-09-01T00:00:00Z" },
        ],
      },
      [],
    );
    expect(both.rows.filter(MethodRow.$is("Linked")).map((row) => row.removable)).toEqual([
      true,
      true,
    ]);
  });
});

describe("live_sessions", () => {
  it("drops revoked and expired sessions and puts the newest first", () => {
    const now = Date.parse("2026-10-31T12:00:00Z");
    const live = live_sessions(
      [
        session("old", "2026-10-01T00:00:00Z"),
        session("revoked", "2026-10-20T00:00:00Z", { revoked_at: "2026-10-21T00:00:00Z" }),
        session("expired", "2026-10-02T00:00:00Z", { expires_at: "2026-10-30T00:00:00Z" }),
        session("new", "2026-10-30T00:00:00Z"),
      ],
      now,
    );
    expect(live.map((found) => found.id)).toEqual(["sess_new", "sess_old"]);
  });

  it("keeps the current session first even when another is newer", () => {
    const now = Date.parse("2026-10-31T12:00:00Z");
    const current = { ...session("current", "2026-10-01T00:00:00Z"), is_current: true };
    const newer = { ...session("new", "2026-10-30T00:00:00Z"), is_current: false };
    expect(live_sessions([newer, current], now).map((found) => found.id)).toEqual([
      "sess_current",
      "sess_new",
    ]);
  });
});

describe("deletion_of", () => {
  it("is scheduled only while a request is pending", () => {
    const base = { requested_at: null, purge_after: null, completed_at: null };
    expect(deletion_of({ ...base, status: "none" })).toEqual(Deletion.None());
    expect(deletion_of({ ...base, status: "cancelled" })).toEqual(Deletion.None());
    expect(
      deletion_of({ ...base, status: "pending", purge_after: "2026-11-30T00:00:00Z" }),
    ).toEqual(Deletion.Scheduled({ purge_after: "2026-11-30T00:00:00Z" }));
  });
});

describe("link_notice_of", () => {
  const at = (query: string) => new URL(`https://artisan.st/dashboard${query}`);

  it("reports how a provider link went", () => {
    expect(link_notice_of(at("?linked=github"))).toEqual(
      Option.some(
        Notice.Done({
          section: "methods",
          message: "GitHub is linked. You can sign in with it now.",
        }),
      ),
    );
    expect(link_notice_of(at("?link_problem=elsewhere&provider=google"))).toEqual(
      Option.some(
        Notice.Failed({
          section: "methods",
          message: "That Google account already signs in to another Artisan account.",
        }),
      ),
    );
  });

  it("ignores anything else", () => {
    expect(link_notice_of(at(""))).toEqual(Option.none());
    expect(link_notice_of(at("?linked=apple"))).toEqual(Option.none());
    expect(link_notice_of(at("?provider=github"))).toEqual(Option.none());
  });
});

const passkey = {
  id: "pky_first",
  name: "Laptop",
  created_at: "2026-12-21T00:00:00Z",
  last_used_at: null,
};
const legacy = {
  email: "casey@example.test",
  methods: [{ kind: "email" as const, created_at: "2026-10-01T00:00:00Z" }],
};

it("does not restore email after adding the first key, even during a stale method reload", () => {
  expect(credentials_of(legacy, []).legacy).toBe(true);
  const single = credentials_of({ ...legacy, legacy_email: true }, [passkey]);
  expect(single.rows[0]).toEqual(MethodRow.Retired({ kind: "email" }));
  expect(single.removable).toBe(false);
  expect(credentials_of({ ...legacy, legacy_email: false }, []).legacy).toBe(false);
});

it("allows either a provider or the key to go when both are available", () => {
  const linked = credentials_of(
    {
      email: legacy.email,
      methods: [{ kind: "github", created_at: "2026-10-01T00:00:00Z" }],
    },
    [passkey],
  );
  expect(linked.removable).toBe(true);
  expect(linked.rows.filter(MethodRow.$is("Linked")).map((method) => method.removable)).toEqual([
    true,
  ]);
});

it("uses positive eligibility to offer a legacy email link and counts every passkey separately", () => {
  const available = credentials_of({ ...legacy, methods: [], legacy_email: true }, []);
  expect(available.rows[0]).toEqual(MethodRow.Unlinked({ kind: "email" }));
  const keys = credentials_of({ ...legacy, methods: [] }, [
    passkey,
    { ...passkey, id: "pky_second" },
  ]);
  expect(keys.removable).toBe(true);
});

describe("plan", () => {
  const gib = 1024 ** 3;
  const quota = (bytes_used: number) => ({
    plan: "ultra" as const,
    subscription: { kind: "staff" as const },
    allowance: { kind: "unlimited" as const },
    period: "2026-12",
    bytes_used,
    bytes_limit: Number.MAX_SAFE_INTEGER,
    bytes_remaining: Number.MAX_SAFE_INTEGER,
    resets_at: "2027-01-01T12:00:00Z",
  });

  it("names Plus by what was added to it", () => {
    const plus = { kind: "plus" as const, extensions: ["adr"] as const };
    expect(plan_name(plus)).toBe("Plus");
    expect(plan_detail(plus)).toBe("Includes ADR with remote desktop");
  });

  it("shows an infinity symbol for Staff and a rounded amount for everyone else", () => {
    expect(allowance_label({ kind: "unlimited" })).toEqual({ shown: "∞", spoken: "Unlimited" });
    expect(allowance_label({ kind: "limited", bytes: 10 * gib }).shown).toBe("10 GB");
    expect(allowance_label({ kind: "limited", bytes: 1024 * gib }).shown).toBe("1 TB");
  });

  it("describes this month's transfer from nothing to terabytes", () => {
    expect(usage_detail(quota(0))).toBe("0 bytes used this month, resets January 1, 2027");
    expect(usage_detail(quota(1.25 * gib))).toBe("1.3 GB used this month, resets January 1, 2027");
    expect(usage_detail(quota(2048 * gib))).toBe("2 TB used this month, resets January 1, 2027");
  });
});
