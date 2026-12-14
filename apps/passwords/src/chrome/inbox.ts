import { Effect } from "effect";
import { Crypto, change_vault, open_vault, revise } from "@artisanstreet/passwords";
import {
  Ticket,
  activity,
  addressed,
  complete,
  permitted,
  registered,
} from "@artisanstreet/passwords/agent";
import { api } from "@artisanstreet/passwords/api";
import { lookup } from "@artisanstreet/passwords/exchange";
import {
  changed,
  find_vault,
  head,
  restore,
  preferences_of,
  trusted,
  type Snapshot,
} from "@artisanstreet/passwords/session";
import { read } from "../../../site/src/lib/passwords/storage.ts";
import { memory, current, storage } from "./session.ts";
import { all, remove, automatic } from "./agents.ts";
import { active } from "./browser.ts";

export const remote = api(
  import.meta.env.VITE_CORE_API_URL ?? "https://api.artisan.st",
  fetch.bind(globalThis),
);
const process_requests = (ticket: Ticket, user: Crypto.Identity, snapshot: Snapshot) =>
  Effect.gen(function* () {
    const { connection } = yield* preferences_of(user, snapshot);
    if (
      !connection ||
      ticket.grant.device !== connection.device ||
      ticket.grant.actor !== user.profile.id
    )
      return yield* remove(ticket);
    const pending = yield* remote.waiting(connection, ticket.recipient);
    if (!pending.some((request) => !ticket.seen.includes(request.id))) return;
    const session = yield* restore(user, snapshot);
    const local = find_vault(session, ticket.vault);
    if (!local || !trusted(session, local)) return yield* remove(ticket);
    if (changed(local) || (yield* active)?.id !== ticket.tab) return;
    const packet = yield* remote.read(connection, ticket.vault);
    const opened = yield* open_vault(user, packet, local.packet);
    const entry = opened.vault.entries.find((value) => value.id === ticket.grant.entry);
    const end = Effect.gen(function* () {
      for (const { id } of pending) {
        if (ticket.seen.includes(id)) continue;
        const request = yield* lookup(remote, connection, id).pipe(
          Effect.orElseSucceed(() => null),
        );
        if (request && addressed(ticket, request))
          yield* remote.decide(connection, id, yield* complete(request, null, "ended"));
      }
      yield* remove(ticket);
    });
    if (!entry) return yield* end;
    const scope = {
      tab: ticket.tab,
      actor: user.profile.id,
      device: connection.device,
      access: packet.access,
      entry,
      browsers: opened.vault.browsers ?? [],
    };
    if (!registered(ticket, scope, Date.now())) return yield* end;
    for (const { id } of pending) {
      if (ticket.seen.includes(id)) continue;
      const request = yield* lookup(remote, connection, id);
      if (!permitted(ticket, request, scope, Date.now())) continue;
      const result = yield* automatic(request, scope, ticket).pipe(
        Effect.orElseSucceed(() => null),
      );
      if (!result) return;
      const { prior, ticket: next } = result;
      const vault = yield* change_vault(
        opened.vault,
        packet.access,
        user.profile.id,
        Date.now(),
        activity(request, entry, prior, next),
      );
      const revised = yield* revise(user, packet, vault);
      yield* remote.write(connection, revised.packet, head(packet).stamp);
      yield* remote.decide(connection, id, yield* complete(request, next));
      return;
    }
  });
const review = (ticket: Ticket) =>
  Effect.gen(function* () {
    const session = yield* current;
    if (
      !session ||
      session.until <= Date.now() ||
      ticket.grant.expires <= Date.now() ||
      ticket.seen.length >= 32
    )
      return yield* remove(ticket);
    if ((yield* active)?.id !== ticket.tab) return;
    const snapshot = yield* read;
    if (!snapshot) return yield* remove(ticket);
    const user = yield* memory.open(snapshot.lock);
    if (!user) return yield* remove(ticket);
    yield* process_requests(ticket, user, snapshot).pipe(
      Effect.ensuring(Effect.sync(() => Crypto.forget_identity(user))),
    );
  });

let running = false;
let timer: ReturnType<typeof setTimeout> | undefined;
const alarm = "agent-requests";
const run = (task: Effect.Effect<unknown, unknown>) => {
  void Effect.runPromise(task.pipe(Effect.ignore));
};
const check = Effect.gen(function* () {
  const tickets = yield* all;
  if (!tickets.length) {
    yield* storage(() => chrome.alarms.clear(alarm));
    return;
  }
  yield* Effect.forEach(tickets, (ticket) => review(ticket).pipe(Effect.ignore));
  if ((yield* all).length) {
    yield* storage(() => chrome.alarms.create(alarm, { delayInMinutes: 0.5 }));
    timer = setTimeout(check_inbox, 5000);
  }
});
export const check_inbox = () => {
  if (running) return;
  clearTimeout(timer);
  running = true;
  run(
    check.pipe(
      Effect.ensuring(
        Effect.sync(() => {
          running = false;
        }),
      ),
    ),
  );
};
export const observe_inbox = () => {
  chrome.alarms.onAlarm.addListener((value) => {
    if (value.name === alarm) check_inbox();
  });
  chrome.storage.session.onChanged.addListener((changes) => {
    if (changes.unlocked && !changes.unlocked.newValue)
      run(Effect.flatMap(all, (items) => Effect.forEach(items, remove)));
    if (
      Object.entries(changes).some(
        ([key, value]) => key.startsWith("agent/") && !value.oldValue && value.newValue,
      )
    )
      check_inbox();
  });
  chrome.tabs.onRemoved.addListener((id) =>
    run(
      Effect.flatMap(all, (items) =>
        Effect.forEach(
          items.filter((ticket) => ticket.tab === id),
          remove,
        ),
      ),
    ),
  );
};
