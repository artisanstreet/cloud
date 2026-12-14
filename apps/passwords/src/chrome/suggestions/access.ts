import { Effect } from "effect";
import { Crypto, denied, type Operation } from "@artisanstreet/passwords";
import { restore, type Session, type Snapshot } from "@artisanstreet/passwords/session";
import { read } from "../../../../site/src/lib/passwords/storage.ts";
import { current, memory, storage } from "../session.ts";
import { allowed, preferences } from "./preferences.ts";
import { website } from "./proposal.ts";
import type { Settings } from "./protocol.ts";

const expired = () => denied("This sign-in expired.");
export const unlocked = Effect.gen(function* () {
  const state = yield* current;
  if (!state || state.until <= Date.now()) return yield* expired();
  return state;
});

export const with_identity = <A>(action: (user: Crypto.Identity) => Operation<A>) =>
  Effect.gen(function* () {
    const state = yield* unlocked;
    const user = yield* Crypto.recover(state.key);
    return yield* action(user).pipe(
      Effect.ensuring(Effect.sync(() => Crypto.forget_identity(user))),
    );
  });

export const with_session = <A>(action: (session: Session, saved: Snapshot) => Operation<A>) =>
  Effect.gen(function* () {
    const saved = yield* read;
    if (!saved) return yield* expired();
    const user = yield* memory.open(saved.lock);
    if (!user) return yield* expired();
    return yield* Effect.gen(function* () {
      const session = yield* restore(user, saved);
      return yield* action(session, saved);
    }).pipe(Effect.ensuring(Effect.sync(() => Crypto.forget_identity(user))));
  });

let cached: { owner: string; settings: Settings } | null = null;
export const reset = () => {
  cached = null;
};
export const rules = Effect.gen(function* () {
  const state = yield* unlocked;
  if (!(yield* allowed)) return yield* expired();
  if (cached?.owner !== state.owner) {
    const settings = yield* with_identity(preferences);
    cached = { owner: state.owner, settings };
  }
  if (!cached.settings.enabled) return yield* expired();
  return { settings: cached.settings, state };
});

export const tab_site = (id: number) =>
  Effect.gen(function* () {
    const tab = yield* storage(() => chrome.tabs.get(id)).pipe(Effect.orElseSucceed(() => null));
    return tab?.url && !tab.incognito ? website(tab.url) : null;
  });

export const permits = (owner: string, tab: number, site: string) =>
  Effect.gen(function* () {
    const { state, settings } = yield* rules;
    if (
      state.owner !== owner ||
      settings.excluded.includes(site) ||
      (yield* tab_site(tab)) !== site
    )
      return yield* expired();
    return settings;
  });
