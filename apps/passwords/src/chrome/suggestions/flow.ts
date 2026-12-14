import { Effect } from "effect";
import { Crypto } from "@artisanstreet/passwords";
import { rules, with_identity, with_session, permits } from "./access.ts";
import { website, proposal } from "./proposal.ts";
import { all, find, lifetime, protect, muted, reveal, valid, put } from "./pending.ts";
import { remove, show } from "./notice.ts";
import { Pending, type Observation, type Attempt } from "./protocol.ts";

export const source = (sender: chrome.runtime.MessageSender) => {
  const tab = sender.tab?.id;
  const site = sender.url && website(sender.url);
  const document = sender.documentId;
  if (
    !site ||
    !document ||
    sender.frameId !== 0 ||
    sender.tab?.incognito ||
    sender.documentLifecycle !== "active" ||
    sender.origin !== site ||
    tab === undefined
  )
    return null;
  return { tab, origin: site, document };
};

type Source = NonNullable<ReturnType<typeof source>>;

const respond = (until: number, frame: Source, attempt: Attempt | null) =>
  attempt && (attempt.stage === "password" || attempt.stage === "challenge")
    ? {
        until,
        attempt: attempt.id,
        expires: attempt.expires,
        challenge: attempt.stage === "challenge",
        navigated: attempt.document !== frame.document,
      }
    : { until };

const present = (attempt: Attempt) =>
  with_session((session) =>
    Effect.gen(function* () {
      const { user } = session;
      if (!valid(attempt, user.profile.id, attempt.origin, Date.now()))
        return yield* remove(attempt);
      const pending = yield* reveal(user, attempt);
      if (pending._tag !== "Login") return;
      const settings = yield* permits(attempt.owner, attempt.tab, attempt.origin);
      const match = proposal(session, settings.vault, attempt.origin, pending.submission);
      if (!match) return yield* remove(attempt);
      const open = (yield* all).some(
        (other) =>
          other.stage === "offer" && valid(other, attempt.owner, attempt.origin, Date.now()),
      );
      if (open) return yield* remove(attempt);
      const offer = yield* protect(
        user,
        {
          ...attempt,
          stage: "offer",
          expires: Date.now() + lifetime,
        },
        Pending.cases.Offer.make({ submission: pending.submission, target: match.target }),
      );
      yield* show(offer, !!match.target.entry, match.shared, settings.notify);
    }),
  );

export const observe = (frame: Source, event: Observation) =>
  Effect.gen(function* () {
    const {
      settings,
      state: { owner, until },
    } = yield* rules;
    const { origin, tab } = frame;
    const previous = yield* find(tab);
    const old = previous && valid(previous, owner, origin, Date.now()) ? previous : null;
    if (previous && !old) yield* remove(previous);
    if (settings.excluded.includes(origin) || (yield* muted(owner, origin))) return null;
    if ("ready" in event) return respond(until, frame, old);
    if ("outcome" in event) {
      if (!old || event.attempt !== old.id || old.stage === "account" || old.stage === "offer")
        return { until };
      if (event.outcome === "rejected") {
        yield* remove(old);
        return { until };
      }
      if (event.outcome === "complete") {
        yield* present(old);
        return { until };
      }
      if (event.outcome === "challenge" && old.stage !== "challenge") {
        const waiting = { ...old, stage: "challenge" as const };
        yield* put(waiting);
        return respond(until, frame, waiting);
      }
      return respond(until, frame, old);
    }
    if (
      old?.stage === "challenge" ||
      (old?.stage === "password" &&
        ("account" in event || (!event.login.username && !event.login.previous)))
    )
      return respond(until, frame, old);
    const record = { ...frame, owner, id: yield* Crypto.id, expires: Date.now() + lifetime };
    const next = yield* with_identity((user) =>
      Effect.gen(function* () {
        const identifier = old?.stage === "account" ? yield* reveal(user, old) : null;
        if (old) yield* remove(old);
        if ("account" in event) {
          if (!event.account.trim()) return null;
          return yield* protect(
            user,
            { ...record, stage: "account" },
            Pending.cases.Account.make({ username: event.account }),
          );
        }
        const username =
          event.login.username || (identifier?._tag === "Account" ? identifier.username : "");
        if (!username && !event.login.previous) return null;
        return yield* protect(
          user,
          { ...record, stage: "password" },
          Pending.cases.Login.make({ submission: { ...event.login, username } }),
        );
      }),
    );
    return respond(until, frame, next);
  });
