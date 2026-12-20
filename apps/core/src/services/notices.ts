import { Data, Effect } from "effect";
import type { CoreError } from "../errors.ts";
import { AppConfigTag, DbTag, db_run, type AppConfig } from "./deps.ts";
import { MailTag } from "./mail.ts";
import { check_budget } from "./ratelimit.ts";
import get_account_contact from "../db/queries/accounts/get-account-contact.sql";

export type RemovedMethod = "email" | "google" | "github" | "passkey";

export type SecurityNotice = Data.TaggedEnum<{
  DeletionRequested: { readonly purge_after: string };
  DeletionCompleted: {};
  TwoStepOff: {};
  SignInMethodRemoved: { readonly method: RemovedMethod };
  SignedOutEverywhere: {};
}>;
export const SecurityNotice = Data.taggedEnum<SecurityNotice>();

type NoticeFailure = Data.TaggedEnum<{
  Lookup: { readonly code: CoreError["code"] };
  Delivery: { readonly code: CoreError["code"] };
  TimedOut: {};
}>;
const NoticeFailure = Data.taggedEnum<NoticeFailure>();

type NoticeOutcome = Data.TaggedEnum<{
  Sent: {};
  Suppressed: {};
  NoAddress: {};
  Failed: { readonly failure: NoticeFailure };
}>;
const NoticeOutcome = Data.taggedEnum<NoticeOutcome>();

const SECONDS_PER_DAY = 24 * 60 * 60;
const DAILY_LIMIT_PER_KIND = 3;
const DAILY_LIMIT_PER_ACCOUNT = 10;
const DELIVERY_TIMEOUT = "10 seconds";

const day_of = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

const method_name = (method: RemovedMethod) =>
  ({ email: "An email link", google: "Google", github: "GitHub", passkey: "A passkey" })[method];

const site_of = (cfg: AppConfig) =>
  (cfg.dashboard_public_base_url ?? cfg.auth_public_base_url ?? cfg.public_base_url).replace(/\/+$/, "");

export const compose = (notice: SecurityNotice, site: string) =>
  SecurityNotice.$match(notice, {
    DeletionRequested: ({ purge_after }) => ({
      subject: "Your Artisan account will be deleted",
      text:
        `You asked to delete your Artisan account. It will be deleted on ${day_of.format(new Date(purge_after))}.\n\n` +
        `To keep your account, sign in at ${site} before then. Signing in cancels the deletion.\n\n` +
        `If this wasn't you, sign in now and check your sign-in methods.`,
    }),
    DeletionCompleted: () => ({
      subject: "Your Artisan account was deleted",
      text:
        `Your Artisan account and everything stored with it have been deleted, as requested.\n\n` +
        `This is the last email about this account.`,
    }),
    TwoStepOff: () => ({
      subject: "Two-step sign-in was turned off",
      text:
        `Two-step sign-in was turned off for your Artisan account.\n\n` +
        `If this wasn't you, sign in at ${site}, turn it back on and sign out everywhere.`,
    }),
    SignInMethodRemoved: ({ method }) => ({
      subject: "A sign-in method was removed",
      text:
        `${method_name(method)} can no longer be used to sign in to your Artisan account.\n\n` +
        `If this wasn't you, sign in at ${site} and check your sign-in methods.`,
    }),
    SignedOutEverywhere: () => ({
      subject: "You were signed out everywhere",
      text:
        `Your Artisan account was signed out on every device and browser.\n\n` +
        `If this wasn't you, sign in at ${site} and check your sign-in methods.`,
    }),
  });

const log_outcome = (account_id: string, notice: SecurityNotice, outcome: NoticeOutcome) => {
  const fields = { account_id, notice: notice._tag, outcome: outcome._tag };
  return NoticeOutcome.$match(outcome, {
    Sent: () => Effect.logInfo("security notice").pipe(Effect.annotateLogs(fields)),
    Suppressed: () => Effect.logInfo("security notice").pipe(Effect.annotateLogs(fields)),
    NoAddress: () => Effect.logWarning("security notice").pipe(Effect.annotateLogs(fields)),
    Failed: ({ failure }) =>
      Effect.logWarning("security notice").pipe(
        Effect.annotateLogs({
          ...fields,
          ...NoticeFailure.$match(failure, {
            Lookup: ({ code }) => ({ reason: "lookup", code }),
            Delivery: ({ code }) => ({ reason: "delivery", code }),
            TimedOut: () => ({ reason: "timed_out" }),
          }),
        }),
      ),
  });
};

const within_budget = (account_id: string, notice: SecurityNotice, now_ms: number) =>
  check_budget(`notice:${notice._tag}:${account_id}`, SECONDS_PER_DAY, DAILY_LIMIT_PER_KIND, now_ms).pipe(
    Effect.zipRight(check_budget(`notice:${account_id}`, SECONDS_PER_DAY, DAILY_LIMIT_PER_ACCOUNT, now_ms)),
    Effect.as(true),
    Effect.catchIf(
      (error) => error.code === "rate_limited",
      () => Effect.succeed(false),
    ),
    Effect.mapError((error) => NoticeFailure.Lookup({ code: error.code })),
  );

const outcome_of = (account_id: string, to: string, notice: SecurityNotice) =>
  Effect.gen(function* () {
    const cfg = yield* AppConfigTag;
    const mail = yield* MailTag;
    const allowed = yield* within_budget(account_id, notice, cfg.now());
    if (!allowed) return NoticeOutcome.Suppressed();
    const site = site_of(cfg);
    yield* mail.send({ to, ...compose(notice, site), confirm_url: site }).pipe(
      Effect.mapError((error) => NoticeFailure.Delivery({ code: error.code })),
      Effect.timeoutFail({ duration: DELIVERY_TIMEOUT, onTimeout: () => NoticeFailure.TimedOut() }),
    );
    return NoticeOutcome.Sent();
  }).pipe(Effect.catchAll((failure) => Effect.succeed(NoticeOutcome.Failed({ failure }))));

export const notify_address = (account_id: string, to: string, notice: SecurityNotice) =>
  outcome_of(account_id, to, notice).pipe(Effect.flatMap((outcome) => log_outcome(account_id, notice, outcome)));

export const notify = (account_id: string, notice: SecurityNotice) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const contact = yield* db_run(() => get_account_contact.run(db, { id: account_id })).pipe(
      Effect.mapError((error) => NoticeFailure.Lookup({ code: error.code })),
    );
    return contact ? yield* outcome_of(account_id, contact.email, notice) : NoticeOutcome.NoAddress();
  }).pipe(
    Effect.catchAll((failure) => Effect.succeed(NoticeOutcome.Failed({ failure }))),
    Effect.flatMap((outcome) => log_outcome(account_id, notice, outcome)),
  );
