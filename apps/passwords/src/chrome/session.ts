import { Effect, Schema } from "effect";
import { Crypto, Unavailable } from "@artisanstreet/passwords";
import type { Memory } from "../../../site/src/lib/passwords/platform.ts";

export const slot = "unlocked";
export const volatile = Schema.Struct({
  salt: Schema.String,
  time: Schema.Number,
  until: Schema.Number,
  owner: Schema.String,
  key: Schema.String,
});
export const storage = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: () =>
      new Unavailable({
        message: "Chrome couldn’t share the unlocked session between Passwords windows.",
      }),
  });

export const current = Effect.gen(function* () {
  const value = (yield* storage(() => chrome.storage.session.get(slot)))[slot];
  return Schema.is(volatile)(value) ? value : null;
});
export const expire = Effect.gen(function* () {
  const item = yield* current;
  if (!item || item.until <= Date.now()) yield* storage(() => chrome.storage.session.remove(slot));
  else yield* storage(() => chrome.alarms.create(slot, { when: item.until }));
});

export const memory: Memory = {
  open: (lock) =>
    Effect.gen(function* () {
      const item = yield* current;
      if (!item || item.until <= Date.now() || item.salt !== lock.salt || item.owner !== lock.owner)
        return null;
      return yield* Crypto.recover(item.key);
    }),
  retain: (session, last_input) =>
    Effect.gen(function* () {
      const until = last_input + session.preferences.auto_lock * 60000;
      if (until <= Date.now()) return;
      const next = {
        time: last_input,
        salt: session.lock.salt,
        owner: session.lock.owner,
        until,
        key: Crypto.recovery_code(session.user),
      };
      yield* storage(() => chrome.storage.session.set({ [slot]: next }));
      yield* storage(() => chrome.alarms.create(slot, { when: until }));
    }),
  clear: () => {
    void chrome.storage.session.remove(slot);
  },
  observe: (close, activity) => {
    const change = (changes: Record<string, chrome.storage.StorageChange>) => {
      const change = changes[slot];
      if (change && !change.newValue) close();
      if (Schema.is(volatile)(change?.newValue)) activity(change.newValue.time);
    };
    chrome.storage.session.onChanged.addListener(change);
    return () => chrome.storage.session.onChanged.removeListener(change);
  },
};
