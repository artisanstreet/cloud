import { Effect, Schema } from "effect";
import { Crypto, decode } from "@artisanstreet/passwords";
import { storage } from "../session.ts";
import { Attempt, Pending } from "./protocol.ts";

export const prefix = "suggestions/tab/";
export const revision = "suggestions/revision";
const key = (tab: number) => prefix + tab;
export const lifetime = 120000;

export const all = Effect.gen(function* () {
  const keys = (yield* storage(() => chrome.storage.session.getKeys())).filter((k) =>
    k.startsWith(prefix),
  );
  return Object.values(yield* storage(() => chrome.storage.session.get(keys))).filter(
    Schema.is(Attempt),
  );
});

export const find = (tab: number) =>
  Effect.gen(function* () {
    const value = (yield* storage(() => chrome.storage.session.get(key(tab))))[key(tab)];
    return Schema.is(Attempt)(value) ? value : null;
  });

export const discard = (attempt: Attempt) =>
  storage(() => chrome.storage.session.remove(key(attempt.tab)));

export const put = (attempt: Attempt) =>
  storage(() => chrome.storage.session.set({ [key(attempt.tab)]: attempt }));

export const mute_prefix = "suggestions/mute/";
const mute_key = (owner: string, site: string) => mute_prefix + Crypto.digest(owner + "/" + site);
export const mute = (attempt: Attempt) =>
  storage(() => chrome.storage.session.set({ [mute_key(attempt.owner, attempt.origin)]: true }));
export const muted = (owner: string, site: string) =>
  Effect.gen(function* () {
    const id = mute_key(owner, site);
    return (yield* storage(() => chrome.storage.session.get(id)))[id] === true;
  });

const purpose = (record: Omit<Attempt, "sealed">) =>
  JSON.stringify([
    "suggestion",
    record.id,
    record.tab,
    record.origin,
    record.document,
    record.expires,
  ]);

export const protect = (user: Crypto.Identity, record: Omit<Attempt, "sealed">, data: Pending) =>
  Effect.gen(function* () {
    const sealed = yield* Crypto.seal_private(user, purpose(record), JSON.stringify(data));
    const next = Attempt.make({ ...record, sealed });
    yield* put(next);
    yield* storage(() => chrome.alarms.create(key(next.tab), { when: next.expires }));
    return next;
  });

export const reveal = (user: Crypto.Identity, attempt: Attempt) =>
  Effect.gen(function* () {
    const text = yield* Crypto.open_private(user, purpose(attempt), attempt.sealed);
    return yield* decode(Schema.fromJsonString(Pending), text, "This sign-in expired.");
  });

export const valid = (attempt: Attempt, owner: string, origin: string, now: number) =>
  attempt.origin === origin && attempt.owner === owner && attempt.expires > now;
