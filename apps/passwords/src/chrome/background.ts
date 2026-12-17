import { observe_inbox } from "./inbox.ts";
import { Effect } from "effect";
import { slot, expire } from "./session.ts";
import { slot as ceremony, receive, cancel_if } from "./passkey.ts";
import { listen } from "./suggestions/events.ts";

observe_inbox();
const run = (action: Effect.Effect<unknown, unknown>) => {
  void Effect.runPromise(action.pipe(Effect.ignore));
};
listen(run);
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === chrome.runtime.OnInstalledReason.INSTALL) void chrome.runtime.openOptionsPage();
});
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === slot) run(expire);
  if (alarm.name === ceremony) run(cancel_if((value) => value.expires <= Date.now()));
});
chrome.windows.onRemoved.addListener((id) => run(cancel_if((value) => value.window === id)));
chrome.tabs.onRemoved.addListener((id) => run(cancel_if((value) => value.tab === id)));
const proxy = chrome.webAuthenticationProxy;
proxy.onCreateRequest.addListener((message) => run(receive("create", message)));
proxy.onGetRequest.addListener((message) => run(receive("get", message)));
proxy.onRequestCanceled.addListener((id) => run(cancel_if((value) => value.pending?.id === id)));
proxy.onIsUvpaaRequest.addListener(({ requestId }) => {
  run(Effect.tryPromise(() => proxy.completeIsUvpaaRequest({ requestId, isUvpaa: true })));
});
