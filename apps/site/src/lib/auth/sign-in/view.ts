import { Data, Match, Option, Schema } from "effect";
import { Email, InvalidEmail } from "@artisanstreet/core-client";
import { failure_message, FinishProblem, Flow } from "./flow.ts";
import { friendly_error } from "./messages.ts";
import { OauthProblem, type Provider } from "./oauth.ts";

export { OauthProblem, type Provider };

export type EmailProblem = Data.TaggedEnum<{
  Missing: {};
  Malformed: {};
  Unchecked: {};
}>;

export const EmailProblem = Data.taggedEnum<EmailProblem>();

export type EmailField = Data.TaggedEnum<{
  Empty: {};
  Filled: { readonly email: string };
  Invalid: { readonly email: string; readonly problem: EmailProblem };
}>;

export const EmailField = Data.taggedEnum<EmailField>();

const is_email = Schema.is(Email);

export const typed_email = (value: string): EmailField =>
  value.trim() === "" ? EmailField.Empty() : EmailField.Filled({ email: value.trim() });

export const checked_email = (value: string): EmailField => {
  const email = value.trim();
  return Match.value(email).pipe(
    Match.when("", () => EmailField.Invalid({ email, problem: EmailProblem.Missing() })),
    Match.when(is_email, () => EmailField.Filled({ email })),
    Match.orElse(() => EmailField.Invalid({ email, problem: EmailProblem.Malformed() })),
  );
};

export type FactorKind = Data.TaggedEnum<{
  Authenticator: {};
  Recovery: {};
}>;

export const FactorKind = Data.taggedEnum<FactorKind>();

export const problem_message = (kind: FactorKind) =>
  FinishProblem.$match({
    CodeRejected: () => rejected_message(kind),
    Failed: ({ message }) => message,
  });

export const finish_error_of = (flow: Flow, kind: FactorKind): Option.Option<string> =>
  Flow.$is("Approved")(flow) ? Option.map(flow.error, problem_message(kind)) : failure_message(flow);

export type Feedback = Data.TaggedEnum<{
  None: {};
  Error: { readonly message: string };
  Success: { readonly message: string };
}>;

export const Feedback = Data.taggedEnum<Feedback>();

export const email_problem_message = EmailProblem.$match({
  Missing: () => "Enter your email address and we'll send you a 6-digit code.",
  Malformed: () => friendly_error(new InvalidEmail()),
  Unchecked: () => "We couldn't check that email. Try again in a moment.",
});

const provider_name: Record<Provider, string> = { google: "Google", github: "GitHub" };

export const oauth_message = (provider: Provider, problem: OauthProblem): string =>
  OauthProblem.$match(problem, {
    Denied: () => `${provider_name[provider]} sign-in was cancelled. Press the button to try again.`,
    Unavailable: () => `${provider_name[provider]} didn't answer our sign-in request. Try again in a moment.`,
    NoVerifiedEmail: () =>
      `${provider_name[provider]} didn't share a verified email with us. Verify it there, then try again.`,
    EmailTaken: () => "That email already has an account. Sign in the way you usually do.",
  });

export const tone_of = Feedback.$match({
  None: () => "none",
  Error: () => "error",
  Success: () => "success",
});

export const rejected_message = FactorKind.$match({
  Authenticator: () => "That code didn't match. Codes refresh every 30 seconds, so try the latest one.",
  Recovery: () => "That recovery code didn't work. Each one only works once, so try another.",
});
