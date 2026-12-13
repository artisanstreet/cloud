import { Effect, Schema } from "effect";
import { Crypto, denied } from "@artisanstreet/passwords";
import { Ticket, authorize } from "@artisanstreet/passwords/agent";
import type { Agents } from "../../../site/src/lib/passwords/platform.ts";
import { storage } from "./session.ts";
import { active, fill_tab } from "./browser.ts";

export const prefix = "agent/";
export const address = (ticket: Ticket) => prefix + Crypto.digest(ticket.recipient);
export const all = Effect.gen(function* () {
  const keys = (yield* storage(() => chrome.storage.session.getKeys())).filter((name) =>
    name.startsWith(prefix),
  );
  const raw = yield* storage(() => chrome.storage.session.get(keys));
  return Object.values(raw).filter(Schema.is(Ticket));
});
export const save = (ticket: Ticket) =>
  storage(() => chrome.storage.session.set({ [address(ticket)]: ticket }));
export const remove = (ticket: Ticket) =>
  storage(() => chrome.storage.session.remove(address(ticket)));
export const agents: Agents = {
  list: Effect.map(all, (tickets) => tickets.filter((ticket) => ticket.expires > Date.now())),
  remove,
  fill: (request, vault, entry, persist) =>
    Effect.gen(function* () {
      const tab = yield* active;
      const { intent } = request;
      if (!tab || intent._tag !== "Website" || intent.site !== tab.origin)
        return yield* denied("Review this request on the matching website.");
      if (persist && (yield* all).length >= 6)
        return yield* denied("Revoke an existing agent session first.");
      const ticket = persist
        ? yield* authorize(request, { tab: tab.id, vault, entry: entry.id }, Date.now())
        : null;
      yield* fill_tab(intent.site, entry, intent.action, tab.id);
      if (ticket) yield* save(ticket);
      return ticket;
    }),
};
