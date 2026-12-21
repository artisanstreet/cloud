import { Data, Match, Schema } from "effect";
import { Email, InvalidEmail } from "@artisanstreet/core-client";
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

export type Feedback = Data.TaggedEnum<{
  None: {};
  Error: { readonly message: string };
  Success: { readonly message: string };
}>;

export const Feedback = Data.taggedEnum<Feedback>();

export const email_problem_message = EmailProblem.$match({
  Missing: () => "Enter your email address and we'll send you a sign-in link.",
  Malformed: () => friendly_error(new InvalidEmail()),
  Unchecked: () => "We couldn’t send a verification code. Please try again.",
});

const provider_name: Record<Provider, string> = { google: "Google", github: "GitHub" };

export const oauth_message = (provider: Provider, problem: OauthProblem): string =>
  OauthProblem.$match(problem, {
    Denied: () =>
      `${provider_name[provider]} sign-in was cancelled. Press the button to try again.`,
    Unavailable: () =>
      `${provider_name[provider]} didn't answer our sign-in request. Try again in a moment.`,
    NoVerifiedEmail: () =>
      `${provider_name[provider]} didn't share a verified email with us. Verify it there, then try again.`,
    EmailTaken: () => "That email already has an account. Sign in the way you usually do.",
  });

export const tone_of = Feedback.$match({
  None: () => "none",
  Error: () => "error",
  Success: () => "success",
});
