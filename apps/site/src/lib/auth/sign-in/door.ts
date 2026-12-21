import { Data } from "effect";
import type { OauthProblem, Provider } from "./oauth.ts";
import {
  email_problem_message,
  EmailField,
  EmailProblem,
  Feedback,
  oauth_message,
} from "./view.ts";

export type Door = Data.TaggedEnum<{
  Ready: {};
  AskingPasskey: {};
  PasskeyFailed: {};
  Redirecting: { readonly provider: Provider };
  ProviderFailed: { readonly provider: Provider; readonly problem: OauthProblem };
  KnownEmail: {};
  SignedIn: {};
  Email: { readonly field: EmailField };
  Looking: { readonly email: string };
  SignUp: { readonly email: string; readonly request_id: string };
}>;

export const Door = Data.taggedEnum<Door>();

export type Side = "login" | "sign-up";

const login = (): Side => "login";
const sign_up = (): Side => "sign-up";

export const side_of = Door.$match({
  Ready: login,
  AskingPasskey: login,
  PasskeyFailed: login,
  Redirecting: login,
  ProviderFailed: login,
  KnownEmail: login,
  SignedIn: login,
  Email: sign_up,
  Looking: sign_up,
  SignUp: sign_up,
});

const yes = () => true;
const no = () => false;

export const busy_of = Door.$match({
  Ready: no,
  AskingPasskey: yes,
  PasskeyFailed: no,
  Redirecting: yes,
  ProviderFailed: no,
  KnownEmail: no,
  SignedIn: yes,
  Email: no,
  Looking: yes,
  SignUp: no,
});

export const passkey_feedback = (door: Door): Feedback =>
  Door.$is("PasskeyFailed")(door)
    ? Feedback.Error({ message: "We couldn't sign you in with a passkey. Try again in a moment." })
    : Door.$is("KnownEmail")(door)
      ? Feedback.Success({
          message: "You already have an account. Sign in the way you usually do.",
        })
      : Feedback.None();

export const provider_feedback = (door: Door): Feedback =>
  Door.$is("ProviderFailed")(door)
    ? Feedback.Error({ message: oauth_message(door.provider, door.problem) })
    : Feedback.None();

export const email_feedback = (door: Door): Feedback =>
  Door.$is("Email")(door) && EmailField.$is("Invalid")(door.field)
    ? Feedback.Error({
        message: EmailProblem.$is("Missing")(door.field.problem)
          ? "Enter your email address to get a 6-digit code."
          : email_problem_message(door.field.problem),
      })
    : Feedback.None();

export const asking_passkey = (door: Door): boolean =>
  Door.$is("AskingPasskey")(door) || Door.$is("SignedIn")(door);
