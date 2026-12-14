import { Effect } from "effect";
import { afterEach, expect, it, vi } from "vitest";
import { Crypto } from "@artisanstreet/passwords";
import {
  add_vault,
  initial_session,
  restore,
  snapshot,
  type Snapshot,
} from "@artisanstreet/passwords/session";
import { decide } from "../../../src/chrome/suggestions/decision.ts";
import { observe, source } from "../../../src/chrome/suggestions/flow.ts";
import { all, find, lifetime, reveal } from "../../../src/chrome/suggestions/pending.ts";
import { preferences, write_settings } from "../../../src/chrome/suggestions/preferences.ts";
import { reset } from "../../../src/chrome/suggestions/access.ts";
import { memory } from "../../../src/chrome/session.ts";

let saved: Snapshot | null = null;
vi.mock("../../../../site/src/lib/passwords/storage.ts", async () => {
  const { Effect } = await import("effect");
  return {
    read: Effect.sync(() => saved),
    store: (value: Snapshot, expected: string) =>
      Effect.sync(() => {
        expect(saved?.version).toBe(expected);
        saved = value;
      }),
  };
});

const area = () => {
  const values = new Map<string, unknown>();
  return {
    getKeys: async () => [...values.keys()],
    get: async (keys: string | string[]) =>
      Object.fromEntries([keys].flat().map((k) => [k, values.get(k)])),
    set: async (items: Record<string, unknown>) =>
      Object.entries(items).forEach(([k, v]) => values.set(k, v)),
    remove: async (key: string) => values.delete(key),
    setAccessLevel: async () => undefined,
  };
};

const origin = "https://mail.example.test";
const frame = { origin, tab: 10, document: "sign-in" };
const login = { username: "avery@example.org", password: "synthetic passphrase" };
const start = Effect.gen(function* () {
  const user = yield* Crypto.create_identity;
  const lock = yield* Crypto.lock(user, "synthetic vault secret");
  const session = yield* add_vault(initial_session(user, lock), "Personal", 1);
  const original = yield* snapshot(session);
  saved = original;
  const storage = { local: area(), session: area() };
  vi.stubGlobal("chrome", {
    storage,
    action: { setBadgeText: async () => undefined, setTitle: async () => undefined },
    permissions: { contains: async () => true },
    alarms: { create: async () => undefined, clear: async () => true },
    tabs: { get: async () => ({ url: origin + "/account" }), query: async () => [] },
  });
  yield* memory.retain(session, Date.now());
  yield* write_settings(user, { enabled: true, notify: false, excluded: [], vault: null });
  return { user, original };
});

afterEach(() => {
  reset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  saved = null;
});

it("accepts a live top-level HTTPS document and rejects private, embedded or mismatched origins", () => {
  const sender = {
    url: origin + "/sign-in",
    origin,
    frameId: 0,
    documentId: frame.document,
    documentLifecycle: "active" as const,
    tab: { id: frame.tab, incognito: false } as chrome.tabs.Tab,
  };
  expect(source(sender)).toEqual(frame);
  expect(source({ ...sender, frameId: 2 })).toBeNull();
  expect(source({ ...sender, tab: { ...sender.tab, incognito: true } })).toBeNull();
  expect(source({ ...sender, origin: "https://other.example.test" })).toBeNull();
  expect(source({ ...sender, documentLifecycle: "prerender" })).toBeNull();
});

it("keeps the first password through a challenge, saves once upon approval, then suppresses the same login", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { user, original } = yield* start;
      yield* observe(frame, { account: login.username });
      yield* observe(frame, { login: { ...login, username: "" } });
      const attempt = (yield* find(frame.tab))!;
      for (const field of [login.username, login.password])
        expect(JSON.stringify(attempt)).not.toContain(field);
      const challenge = { ...frame, document: "code" };
      yield* observe(challenge, { outcome: "challenge", attempt: attempt.id });
      yield* observe(challenge, { login: { ...login, password: "ignored challenge value" } });
      const waiting = (yield* find(frame.tab))!;
      expect(yield* reveal(user, waiting)).toMatchObject({ submission: login });
      expect(saved).toBe(original);
      yield* observe(
        { ...frame, document: "dashboard" },
        { outcome: "complete", attempt: attempt.id },
      );
      expect((yield* find(frame.tab))?.stage).toBe("offer");
      expect(saved).toBe(original);
      yield* decide(attempt.id, "save", false);
      const updated = yield* restore(user, saved!);
      expect(updated.vaults[0]?.vault.entries[0]?.fields.content).toMatchObject(login);
      expect(yield* all).toHaveLength(0);
      expect((yield* Effect.flip(decide(attempt.id, "save", false)))._tag).toBe("Denied");
      yield* observe(frame, { login });
      const duplicate = (yield* find(frame.tab))!;
      yield* observe(frame, { outcome: "complete", attempt: duplicate.id });
      expect(yield* all).toHaveLength(0);
    }),
  ));

it("discards stale results from another submission, a changed origin, a failed login or an expired offer", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { original } = yield* start;
      yield* observe(frame, { login });
      const first = (yield* find(frame.tab))!;
      yield* observe(frame, { login: { ...login, password: "replacement" } });
      const second = (yield* find(frame.tab))!;
      yield* observe(frame, { outcome: "complete", attempt: first.id });
      expect((yield* find(frame.tab))?.stage).toBe("password");
      yield* observe(frame, { outcome: "rejected", attempt: second.id });
      expect(yield* all).toHaveLength(0);
      yield* observe(frame, { login });
      yield* observe({ ...frame, origin: "https://elsewhere.test" }, { ready: true });
      expect(yield* all).toHaveLength(0);
      yield* observe(frame, { login });
      const last = (yield* find(frame.tab))!;
      yield* observe(frame, { outcome: "complete", attempt: last.id });
      vi.setSystemTime(Date.now() + lifetime + 1);
      expect((yield* Effect.flip(decide(last.id, "save", false)))._tag).toBe("Denied");
      expect(yield* all).toHaveLength(0);
      expect(saved).toBe(original);
    }),
  ));

it.each(["dismiss", "never"] as const)(
  "limits the %s decision to this site and persists only an explicit exclusion",
  (action) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { user, original } = yield* start;
        for (const tab of [10, 11]) {
          const source = { ...frame, tab };
          yield* observe(source, { login });
          const attempt = (yield* find(tab))!;
          yield* observe(source, { outcome: "complete", attempt: attempt.id });
        }
        expect(yield* all).toHaveLength(1);
        const offer = (yield* find(frame.tab))!;
        yield* decide(offer.id, action, false);
        expect(yield* observe(frame, { login })).toBeNull();
        expect(yield* all).toHaveLength(0);
        expect((yield* preferences(user)).excluded).toEqual(action === "never" ? [origin] : []);
        yield* observe({ ...frame, origin: "https://elsewhere.test" }, { login });
        expect((yield* find(frame.tab))?.stage).toBe("password");
        expect(saved).toBe(original);
      }),
    ),
);
