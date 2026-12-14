import { Effect, Schema } from "effect";
import { Unavailable, denied, origin } from "@artisanstreet/passwords";
import { ceremony, Ceremony } from "@artisanstreet/passwords/passkey";
import type { Passkeys } from "../../../site/src/lib/passwords/platform.ts";

export const slot = "passkey";
const reservation = Schema.Struct({
  tab: Schema.Int,
  site: Schema.String,
  expires: Schema.Number,
  pending: Schema.NullOr(Schema.Struct({ id: Schema.Int, request: Ceremony })),
  window: Schema.NullOr(Schema.Int),
});
type Reservation = typeof reservation.Type;
const failure = () =>
  new Unavailable({
    message: "Chrome couldn’t finish the passkey request. Try again on the website.",
  });
const chrome_call = <T>(run: () => Promise<T>) => Effect.tryPromise({ try: run, catch: failure });
const current = Effect.gen(function* () {
  const stored = (yield* chrome_call(() => chrome.storage.session.get(slot)))[slot];
  return Schema.is(reservation)(stored) ? stored : null;
});
const keep = (value: Reservation) =>
  chrome_call(() => chrome.storage.session.set({ [slot]: value }));
const proxy = globalThis.chrome?.webAuthenticationProxy;
export const stop = Effect.gen(function* () {
  yield* chrome_call(() => chrome.storage.session.remove(slot)).pipe(Effect.ignore);
  yield* chrome_call(() => chrome.alarms.clear(slot)).pipe(Effect.ignore);
  yield* chrome_call(() => proxy.detach()).pipe(Effect.ignore);
});
const send = (operation: "create" | "get", id: number, response: string | null) => {
  const data = response
    ? { requestId: id, responseJson: response }
    : {
        requestId: id,
        error: { name: "NotAllowedError", message: "The user didn’t approve the passkey request." },
      };
  return chrome_call(() =>
    operation === "create" ? proxy.completeCreateRequest(data) : proxy.completeGetRequest(data),
  );
};
const validate_tab = (value: Reservation) =>
  Effect.gen(function* () {
    const tab = yield* chrome_call(() => chrome.tabs.get(value.tab));
    if (!tab.active || value.expires < Date.now() || !tab.url || origin(tab.url) !== value.site)
      return yield* denied("Return to the original tab and start the request again.");
  });
export const receive = (
  operation: "create" | "get",
  message: chrome.webAuthenticationProxy.CreateRequest,
) =>
  Effect.gen(function* () {
    const value = yield* current;
    if (!value || value.pending) return yield* send(operation, message.requestId, null);
    yield* validate_tab(value);
    const request = yield* ceremony(value.site, operation, message.requestDetailsJson);
    const pending = { id: message.requestId, request };
    const deadline = Date.now() + 120000;
    yield* keep({ ...value, pending, expires: deadline });
    yield* chrome_call(() => chrome.alarms.create(slot, { when: deadline }));
    const window = yield* chrome_call(() =>
      chrome.windows.create({
        type: "popup",
        url: chrome.runtime.getURL("index.html?passkey=" + pending.id),
        focused: true,
        width: 480,
        height: 630,
      }),
    );
    if (!window?.id) return yield* Effect.fail(failure());
    const active = yield* current;
    if (active?.pending?.id === pending.id) yield* keep({ ...active, window: window.id });
  }).pipe(
    Effect.catch(() =>
      send(operation, message.requestId, null).pipe(Effect.ensuring(stop), Effect.ignore),
    ),
  );

export const cancel_if = (matches: (reservation: Reservation) => boolean) =>
  Effect.gen(function* () {
    const value = yield* current;
    if (!value || !matches(value)) return;
    if (value.pending) {
      const { request, id } = value.pending;
      yield* send(request._tag === "Create" ? "create" : "get", id, null).pipe(Effect.ignore);
    }
    yield* stop;
    if (value.window !== null) {
      const id = value.window;
      yield* chrome_call(() => chrome.windows.remove(id)).pipe(Effect.ignore);
    }
  });

const expected = (id: number) =>
  Effect.gen(function* () {
    const value = yield* current;
    if (!value?.pending || value.pending.id !== id || value.expires < Date.now())
      return yield* denied("The website’s passkey request expired.");
    yield* validate_tab(value);
    return value.pending.request;
  });

export const passkeys: Passkeys = {
  start: (site: string) =>
    Effect.gen(function* () {
      const [tab] = yield* chrome_call(() =>
        chrome.tabs.query({ active: true, currentWindow: true }),
      );
      if (!tab?.id || !tab.url || site !== origin(tab.url))
        return yield* denied("Open Passwords on the requesting website.");
      const active = yield* current;
      if (active && active.expires >= Date.now())
        return yield* denied("Finish the current passkey request first.");
      const expires = Date.now() + 60000;
      yield* keep({ tab: tab.id, site, expires, pending: null, window: null });
      yield* chrome_call(() => chrome.alarms.create(slot, { when: expires }));
      const problem = yield* chrome_call(() => proxy.attach());
      if (problem) return yield* Effect.fail(failure());
    }),
  request: expected,
  finish: (id, response) =>
    Effect.gen(function* () {
      const request = yield* expected(id);
      yield* send(request._tag === "Create" ? "create" : "get", id, response).pipe(
        Effect.ensuring(stop),
      );
      window.close();
    }),
  cancel: cancel_if(() => true),
};
