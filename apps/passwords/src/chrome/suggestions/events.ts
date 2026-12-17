import { Effect, Option, Schema, Semaphore } from "effect";
import type { Operation } from "@artisanstreet/passwords";
import { slot, volatile } from "../session.ts";
import { activate, reconcile } from "./rules.ts";
import { decide, sync_changes } from "./decision.ts";
import { source, observe } from "./flow.ts";
import { setting_prefix } from "./preferences.ts";
import { remove } from "./notice.ts";
import { find, prefix, revision } from "./pending.ts";
import { Decision, Observation } from "./protocol.ts";
import { tab_site } from "./access.ts";
import { website } from "./proposal.ts";

const serial = Semaphore.makeUnsafe(1);
const observation = Schema.decodeUnknownOption(Observation, { onExcessProperty: "error" });
const decision = Schema.decodeUnknownOption(Decision, { onExcessProperty: "error" });
const changed = Schema.Struct({ version: Schema.String, upload: Schema.Boolean });

const reply = (action: Operation<unknown>, send: (value: unknown) => void) =>
  serial.withPermit(action).pipe(
    Effect.matchEffect({
      onSuccess: (value) => Effect.sync(() => send(value)),
      onFailure: () => Effect.sync(() => send(null)),
    }),
  );

const clean = (tab: number, destination?: string | null) =>
  Effect.gen(function* () {
    const record = yield* find(tab);
    if (!record) return;
    if (
      record.expires <= Date.now() ||
      (destination !== undefined ? destination : yield* tab_site(tab)) !== record.origin
    )
      yield* remove(record);
  });

export const listen = (run: (job: Operation<unknown>) => void) => {
  const queue = (job: Operation<unknown>) => run(serial.withPermit(job));
  let listening = false;
  const notifications = () => {
    if (listening || !chrome.notifications) return;
    listening = true;
    chrome.notifications.onButtonClicked.addListener((id, button) => {
      if (id.startsWith("login/"))
        queue(decide(id.slice(6), button === 0 ? "save" : "never", true));
    });
    chrome.notifications.onClicked.addListener((id) => {
      if (id.startsWith("login/")) queue(decide(id.slice(6), "review", true));
    });
    chrome.notifications.onClosed.addListener((id, by_user) => {
      if (by_user && id.startsWith("login/")) queue(decide(id.slice(6), "dismiss", true));
    });
  };
  notifications();
  chrome.runtime.onMessage.addListener((message: unknown, sender, send) => {
    if (sender.id !== chrome.runtime.id) return false;
    if (sender.url?.split(/[?#]/)[0] === chrome.runtime.getURL("index.html")) {
      const input = decision(message);
      if (Option.isNone(input)) return false;
      run(reply(decide(input.value.attempt, input.value.action, false), send));
      return true;
    }
    const frame = source(sender);
    if (!frame) return false;
    const input = observation(message);
    if (Option.isNone(input)) return false;
    run(reply(observe(frame, input.value), send));
    return true;
  });
  chrome.alarms.onAlarm.addListener(({ name }) => {
    if (name.startsWith(prefix)) queue(clean(Number(name.slice(prefix.length))));
  });
  chrome.storage.session.onChanged.addListener((changes) => {
    const change = changes[slot];
    if (
      change &&
      (!Schema.is(volatile)(change.newValue) ||
        !Schema.is(volatile)(change.oldValue) ||
        change.newValue.owner !== change.oldValue.owner ||
        change.newValue.salt !== change.oldValue.salt)
    )
      queue(reconcile);
    const event: unknown = changes[revision]?.newValue;
    if (Schema.is(changed)(event) && event.upload) run(sync_changes(event.version));
  });
  chrome.storage.local.onChanged.addListener((changes) => {
    if (Object.keys(changes).some((key) => key.startsWith(setting_prefix))) queue(reconcile);
  });
  chrome.permissions.onAdded.addListener(() => {
    notifications();
    queue(reconcile);
  });
  chrome.permissions.onRemoved.addListener(() => queue(reconcile));
  chrome.tabs.onActivated.addListener(({ tabId }) => queue(activate(tabId)));
  chrome.tabs.onRemoved.addListener((tab) => queue(clean(tab, null)));
  chrome.tabs.onUpdated.addListener((tab, change) => {
    if (change.url) queue(clean(tab, website(change.url)));
    else if (change.status === "complete") queue(clean(tab));
  });
  chrome.runtime.onInstalled.addListener(() => queue(reconcile));
};
