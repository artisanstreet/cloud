import { Effect } from "effect";
import { denied } from "@artisanstreet/passwords";
import { edit, snapshot, sync, type Session } from "@artisanstreet/passwords/session";
import { store } from "../../../../site/src/lib/passwords/storage.ts";
import { remote } from "../inbox.ts";
import { storage } from "../session.ts";
import { stop_site, update_exclusions } from "./rules.ts";
import { with_session, tab_site, permits } from "./access.ts";
import { all, mute, reveal, revision, valid } from "./pending.ts";
import { proposal, same_target } from "./proposal.ts";
import { remove } from "./notice.ts";
import type { Attempt, Action } from "./protocol.ts";

const expired = () => denied("This suggestion expired. Open Passwords to review the login.");

export const match_offer = (attempt: Attempt, session: Session) =>
  Effect.gen(function* () {
    if (
      attempt.stage !== "offer" ||
      !valid(attempt, session.user.profile.id, attempt.origin, Date.now())
    )
      return yield* expired();
    const pending = yield* reveal(session.user, attempt);
    if (pending._tag !== "Offer") return yield* expired();
    const settings = yield* permits(attempt.owner, attempt.tab, attempt.origin);
    const match = proposal(session, settings.vault, attempt.origin, pending.submission);
    if (!match || !same_target(match.target, pending.target)) return yield* expired();
    return match;
  });

const review = (attempt: Attempt) =>
  Effect.gen(function* () {
    yield* permits(attempt.owner, attempt.tab, attempt.origin);
    const tab = yield* storage(() => chrome.tabs.update(attempt.tab, { active: true }));
    if (!tab) return yield* expired();
    const { windowId } = tab;
    yield* storage(() => chrome.windows.update(windowId, { focused: true }));
    yield* storage(() => chrome.action.openPopup({ windowId }));
    return "Review the login in Passwords.";
  });

const broadcast = (version: string, upload: boolean) =>
  storage(() => chrome.storage.session.set({ [revision]: { version, upload } })).pipe(
    Effect.ignore,
  );

const save = (attempt: Attempt, native: boolean) =>
  with_session((session, saved) =>
    Effect.gen(function* () {
      const match = yield* match_offer(attempt, session);
      if (native && match.shared) return yield* review(attempt);
      const next = yield* edit(session, match.target.vault, match.change, Date.now());
      const local = yield* snapshot(next);
      yield* permits(attempt.owner, attempt.tab, attempt.origin);
      if (attempt.expires <= Date.now()) return yield* expired();
      yield* store(local, saved.version);
      yield* remove(attempt);
      yield* broadcast(local.version, !!next.preferences.connection);
      return match.target.entry ? "Password updated" : "Password saved";
    }),
  );

export const sync_changes = (version: string) =>
  with_session((session, saved) =>
    Effect.gen(function* () {
      if (!session.preferences.connection || version !== saved.version) return;
      const synced = yield* sync(session, remote);
      const updated = yield* snapshot(synced);
      yield* store(updated, saved.version);
      yield* broadcast(updated.version, false);
    }),
  );

export const decide = (id: string, action: Action | "review", native: boolean) =>
  Effect.gen(function* () {
    const records = yield* all;
    const attempt = records.find((r) => r.id === id && r.stage === "offer");
    if (!attempt) return yield* expired();
    if (attempt.expires <= Date.now() || (yield* tab_site(attempt.tab)) !== attempt.origin) {
      yield* remove(attempt);
      return yield* expired();
    }
    if (action === "dismiss" || action === "never") {
      if (action === "never") yield* update_exclusions(attempt);
      else {
        yield* mute(attempt);
        yield* stop_site(attempt.origin);
      }
      for (const item of records) {
        if (item.owner === attempt.owner && item.origin === attempt.origin) yield* remove(item);
      }
      return action === "never" ? "Saving disabled for this site" : "Dismissed";
    }
    if (action === "review") return yield* review(attempt);
    return yield* save(attempt, native).pipe(Effect.tapError(() => remove(attempt)));
  });
