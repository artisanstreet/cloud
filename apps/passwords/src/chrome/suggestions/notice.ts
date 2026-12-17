import { Effect } from "effect";
import { storage } from "../session.ts";
import { discard, prefix } from "./pending.ts";
import type { Attempt } from "./protocol.ts";

const notice_id = (id: string) => "login/" + id;

export const hide = (id: string) =>
  chrome.notifications
    ? storage(() => chrome.notifications.clear(notice_id(id))).pipe(Effect.ignore)
    : Effect.void;

export const remove = (attempt: Attempt) =>
  Effect.gen(function* () {
    yield* discard(attempt);
    yield* storage(() => chrome.alarms.clear(prefix + attempt.tab)).pipe(Effect.ignore);
    if (attempt.stage !== "offer") return;
    yield* storage(() => chrome.action.setBadgeText({ tabId: attempt.tab, text: "" })).pipe(
      Effect.ignore,
    );
    yield* storage(() => chrome.action.setTitle({ tabId: attempt.tab, title: "" })).pipe(
      Effect.ignore,
    );
    yield* hide(attempt.id);
  });

export const show = (attempt: Attempt, update: boolean, shared: boolean, notify: boolean) =>
  Effect.gen(function* () {
    const tabId = attempt.tab;
    const label = update ? "Update" : "Save";
    const title = label + (shared ? " shared password?" : " password?");
    yield* storage(() => chrome.action.setBadgeText({ tabId, text: update ? "Edit" : "Save" }));
    yield* storage(() => chrome.action.setTitle({ tabId, title: "Artisan Passwords · " + title }));
    if (!notify) return;
    const host = new URL(attempt.origin).host;
    yield* storage(() =>
      chrome.notifications.create(notice_id(attempt.id), {
        type: "basic",
        title,
        message: host,
        iconUrl: chrome.runtime.getURL("icons/icon-128.png"),
        silent: true,
        requireInteraction: false,
        buttons: [{ title: shared ? "Review" : label }, { title: "Never for this site" }],
      }),
    ).pipe(Effect.ignore);
    yield* Effect.forkDetach(hide(attempt.id).pipe(Effect.delay(8000)));
  });
