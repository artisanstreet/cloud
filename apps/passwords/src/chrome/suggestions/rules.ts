import { Effect } from "effect";
import { denied } from "@artisanstreet/passwords";
import { storage } from "../session.ts";
import { reset, rules, with_identity } from "./access.ts";
import { hosts, preferences, write_settings } from "./preferences.ts";
import { all, valid, muted } from "./pending.ts";
import { remove } from "./notice.ts";
import { website } from "./proposal.ts";
import type { Attempt } from "./protocol.ts";

const id = "password-suggestions";
const scripts = { ids: [id] };

export const update_exclusions = (attempt: Attempt) =>
  with_identity((user) =>
    Effect.gen(function* () {
      if (!valid(attempt, user.profile.id, attempt.origin, Date.now()))
        return yield* denied("This suggestion expired.");
      const settings = yield* preferences(user);
      yield* write_settings(user, {
        ...settings,
        excluded: [...new Set([...settings.excluded, attempt.origin])],
      });
      reset();
    }),
  );

const stop = (tabId: number) =>
  storage(() => chrome.tabs.sendMessage(tabId, "stop-suggestions", { frameId: 0 })).pipe(
    Effect.ignore,
  );

export const stop_site = (origin: string) =>
  Effect.gen(function* () {
    const tabs = yield* storage(() => chrome.tabs.query({}));
    for (const tab of tabs) {
      if (tab.id !== undefined && tab.url && website(tab.url) === origin) yield* stop(tab.id);
    }
  }).pipe(Effect.ignore);

const refresh = (tabId: number) =>
  storage(() => chrome.tabs.sendMessage(tabId, "refresh-suggestions", { frameId: 0 })).pipe(
    Effect.orElseSucceed(() => false),
  );

export const activate = (tabId: number) =>
  Effect.gen(function* () {
    const { settings, state } = yield* rules;
    const tab = yield* storage(() => chrome.tabs.get(tabId));
    const site = tab.url && website(tab.url);
    if (
      !site ||
      tab.incognito ||
      !tab.active ||
      settings.excluded.includes(site) ||
      (yield* muted(state.owner, site))
    )
      return;
    if ((yield* refresh(tabId)) === true) return;
    yield* storage(() =>
      chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] },
        world: "ISOLATED",
        files: ["suggestions.js"],
      }),
    ).pipe(Effect.ignore);
  });

export const reconcile = Effect.gen(function* () {
  reset();
  const access = yield* rules.pipe(Effect.orElseSucceed(() => null));
  const installed =
    (yield* storage(() => chrome.scripting.getRegisteredContentScripts(scripts))).length > 0;
  if (!access && installed)
    yield* storage(() => chrome.scripting.unregisterContentScripts(scripts));
  for (const record of yield* all) {
    if (
      !access ||
      access.state.owner !== record.owner ||
      access.settings.excluded.includes(record.origin) ||
      record.expires <= Date.now()
    )
      yield* remove(record);
  }
  if (!access && !installed) return;
  if (access && !installed) {
    yield* storage(() =>
      chrome.scripting.registerContentScripts([
        {
          id,
          matches: hosts,
          excludeMatches: ["https://*.artisan.st/*"],
          allFrames: false,
          persistAcrossSessions: false,
          js: ["suggestions.js"],
          runAt: "document_start",
          world: "ISOLATED",
        },
      ]),
    );
  }
  const tabs = yield* storage(() => chrome.tabs.query({}));
  yield* Effect.forEach(
    tabs,
    (tab) =>
      Effect.gen(function* () {
        const tabId = tab.id;
        if (tabId === undefined) return;
        if (!access || !tab.url || access.settings.excluded.includes(new URL(tab.url).origin)) {
          yield* stop(tabId);
        } else if (tab.active) yield* activate(tabId).pipe(Effect.ignore);
        else yield* refresh(tabId);
      }),
    { concurrency: 8 },
  );
});
