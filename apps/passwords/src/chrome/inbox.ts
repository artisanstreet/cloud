import { Effect, Schema } from "effect";
import {
  Change,
  Crypto,
  change_vault,
  member_role,
  open_vault,
  revise,
} from "@artisanstreet/passwords";
import { Ticket, complete, permitted } from "@artisanstreet/passwords/agent";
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
import { all, remove, save, address } from "./agents.ts";
import { active, fill_tab } from "./browser.ts";

const remote = api(
  import.meta.env.VITE_CORE_API_URL ?? "https://api.artisan.st",
  fetch.bind(globalThis),
);
const process_requests = (ticket: Ticket, user: Crypto.Identity, snapshot: Snapshot) =>
  Effect.gen(function* () {
    const { connection } = yield* preferences_of(user, snapshot);
    if (!connection) return yield* remove(ticket);
    const pending = yield* remote.waiting(connection, ticket.recipient);
    if (!pending.some((request) => !ticket.seen.includes(request.id))) return;
    const session = yield* restore(user, snapshot);
    const local = find_vault(session, ticket.vault);
    if (!local || !trusted(session, local)) return yield* remove(ticket);
    if (changed(local) || (yield* active)?.id !== ticket.tab) return;
    for (const { id } of pending) {
      if (ticket.seen.includes(id)) continue;
      const request = yield* lookup(remote, connection, id);
      const packet = yield* remote.read(connection, ticket.vault);
      const opened = yield* open_vault(user, packet, local.packet);
      const entry = opened.vault.entries.find((value) => value.id === ticket.entry);
      if (!entry || !permitted(ticket, request, packet.access, entry, Date.now())) continue;
      const key = address(ticket);
      const updated = { ...ticket, seen: [...ticket.seen, id] };
      const present = (yield* storage(() => chrome.storage.session.get(key)))[key];
      const unlocked = yield* current;
      if (
        !unlocked ||
        unlocked.until <= Date.now() ||
        !Schema.is(Ticket)(present) ||
        present.secret !== ticket.secret
      )
        return;
      yield* save(updated);
      const fill = fill_tab(ticket.site, entry, ticket.action, ticket.tab);
      const success = yield* Effect.match(fill, { onSuccess: () => true, onFailure: () => false });
      const box = success ? yield* complete(request, updated) : null;
      yield* remote.decide(connection, id, box);
      if (success && member_role(packet.access, user.profile.id) !== "Viewer") {
        const audit = Change.Audit({
          action: ticket.action === "login" ? "Filled login" : "Filled verification code",
          subject: ticket.site + " · " + ticket.agent + " · " + ticket.thread,
        });
        const vault = yield* change_vault(
          opened.vault,
          packet.access,
          user.profile.id,
          Date.now(),
          audit,
        );
        const next = yield* revise(user, packet, vault);
        yield* remote.write(connection, next.packet, head(packet).stamp);
      }
      return;
    }
  });
const review = (ticket: Ticket) =>
  Effect.gen(function* () {
    const session = yield* current;
    if (
      !session ||
      session.until <= Date.now() ||
      ticket.expires <= Date.now() ||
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
