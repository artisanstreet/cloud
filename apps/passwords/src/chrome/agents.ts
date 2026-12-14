import { Effect, Schema } from "effect";
import { Crypto, denied, Unavailable, type Operation } from "@artisanstreet/passwords";
import {
  Ticket,
  advance,
  authorize,
  follows,
  permitted,
  type Scope,
} from "@artisanstreet/passwords/agent";
import type { Request } from "@artisanstreet/passwords/exchange";
import type { Agents } from "../../../site/src/lib/passwords/platform.ts";
import { storage, current } from "./session.ts";
import { active, fill_tab } from "./browser.ts";

export const prefix = "agent/";
const address = (ticket: Ticket) => prefix + Crypto.digest(ticket.recipient);
export const all = Effect.gen(function* () {
  const keys = (yield* storage(() => chrome.storage.session.getKeys())).filter((name) =>
    name.startsWith(prefix),
  );
  const raw = yield* storage(() => chrome.storage.session.get(keys));
  return Object.values(raw).filter(Schema.is(Ticket));
});
const save = (ticket: Ticket) =>
  storage(() => chrome.storage.session.set({ [address(ticket)]: ticket }));
export const remove = (ticket: Ticket) =>
  storage(() => chrome.storage.session.remove(address(ticket)));

const acquire = Effect.callback<() => void, Unavailable>((resume) => {
  const release = Promise.withResolvers<void>();
  void navigator.locks
    .request("passwords/agent", () => {
      resume(Effect.succeed(release.resolve));
      return release.promise;
    })
    .catch(() =>
      resume(
        Effect.fail(new Unavailable({ message: "Close other Passwords windows and try again." })),
      ),
    );
});
const exclusive = <A>(task: Operation<A>) =>
  Effect.acquireUseRelease(
    acquire,
    () => task,
    (release) => Effect.sync(release),
  );
import type { CodeValue } from "@artisanstreet/passwords/codes";
const perform = (
  request: Request,
  scope: Scope,
  prior: Ticket | null,
  ticket: Ticket | null,
  code?: CodeValue,
) =>
  Effect.gen(function* () {
    const { intent } = request;
    if (intent._tag !== "Website") return yield* denied("Choose a website request.");
    const unlocked = yield* current;
    if (!unlocked || unlocked.until <= Date.now() || unlocked.owner !== scope.actor)
      return yield* denied("Unlock Passwords first.");
    if (prior) yield* remove(prior);
    yield* fill_tab(intent.site, scope.entry, intent.action, scope.tab, code);
    if (ticket) yield* save(ticket);
    return { prior, ticket };
  });
const expired = () => denied("This sign-in ended. Ask the agent to start a new login in this tab.");
export const automatic = (request: Request, scope: Scope, ticket: Ticket) =>
  exclusive(
    Effect.gen(function* () {
      const latest = (yield* all).find((item) => item.grant.id === ticket.grant.id);
      const now = Date.now();
      if (!latest || !permitted(latest, request, scope, now)) return yield* expired();
      return yield* perform(request, scope, latest, yield* advance(latest, request, scope, now));
    }),
  );
export const agents: Agents = {
  list: Effect.gen(function* () {
    const tab = yield* active;
    return (yield* all).filter((item) => item.tab === tab?.id && item.grant.expires > Date.now());
  }),
  disconnect: (device) =>
    exclusive(
      Effect.gen(function* () {
        for (const item of yield* all) if (item.grant.device === device) yield* remove(item);
      }),
    ),
  remove: (id) =>
    exclusive(
      Effect.gen(function* () {
        for (const item of yield* all) if (item.grant.id === id) yield* remove(item);
      }),
    ),
  fill: (request, selection, consent, code) =>
    exclusive(
      Effect.gen(function* () {
        const tab = yield* active;
        const { intent } = request;
        if (!tab || intent._tag !== "Website" || intent.site !== tab.origin)
          return yield* denied("Review this request on the matching website.");
        const scope = { ...selection, tab: tab.id };
        const now = Date.now();
        const available = (yield* all).filter((item) => item.grant.expires > now);
        if (intent.action === "factor" || intent.proof) {
          const prior = available.find((item) => follows(item, request, scope, now));
          if (!prior) return yield* expired();
          return yield* perform(
            request,
            scope,
            prior,
            yield* advance(prior, request, scope, now),
            code,
          );
        }
        const ticket = yield* authorize(request, scope, consent, now);
        if (ticket && available.length >= 6)
          return yield* denied("Revoke an existing agent session first.");
        return yield* perform(request, scope, null, ticket);
      }),
    ),
};
