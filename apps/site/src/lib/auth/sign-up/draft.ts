import { Data, Match, Schema } from "effect";
import { Feedback } from "../sign-in/view.ts";

export type Entry = Data.TaggedEnum<{
  SignIn: {};
  Looking: { readonly email: string };
  SignUp: { readonly email: string };
}>;

export const Entry = Data.taggedEnum<Entry>();

export type Username = Data.TaggedEnum<{
  Empty: {};
  Malformed: {};
  Checking: { readonly name: string };
  Free: { readonly name: string };
  Taken: { readonly name: string };
}>;

export const Username = Data.taggedEnum<Username>();

export type EmailCode = Data.TaggedEnum<{
  Typing: {};
  Checking: { readonly code: string };
  Confirmed: { readonly code: string };
  Rejected: {};
}>;

export const EmailCode = Data.taggedEnum<EmailCode>();

export type Passkey = Data.TaggedEnum<{
  Missing: {};
  Asking: {};
  Ready: {};
}>;

export const Passkey = Data.taggedEnum<Passkey>();

export type Creation = Data.TaggedEnum<{
  Waiting: {};
  Creating: {};
  Created: {};
}>;

export const Creation = Data.taggedEnum<Creation>();

export interface Draft {
  readonly display_name: string;
  readonly username: Username;
  readonly code: EmailCode;
  readonly passkey: Passkey;
}

const is_username = Schema.is(Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9_-]{0,31}$/)));

const is_code = Schema.is(Schema.String.check(Schema.isPattern(/^[0-9]{6}$/)));

export const typed_username = (input: string): Username => {
  const name = input.trim().toLowerCase();
  return Match.value(name).pipe(
    Match.when("", () => Username.Empty()),
    Match.when(is_username, () => Username.Checking({ name })),
    Match.orElse(() => Username.Malformed()),
  );
};

export const typed_code = (input: string): EmailCode => {
  const code = input.replace(/\s/g, "");
  return is_code(code) ? EmailCode.Checking({ code }) : EmailCode.Typing();
};

export const details_done = (draft: Draft): boolean =>
  draft.display_name.trim() !== "" && Username.$is("Free")(draft.username) && EmailCode.$is("Confirmed")(draft.code);

export const can_create = (draft: Draft): boolean => details_done(draft) && Passkey.$is("Ready")(draft.passkey);

export const username_feedback = Username.$match({
  Empty: () => Feedback.None(),
  Malformed: () => Feedback.Error({ message: "Use letters, numbers, - and _, starting with a letter or number." }),
  Checking: () => Feedback.None(),
  Free: ({ name }) => Feedback.Success({ message: `${name} is available.` }),
  Taken: ({ name }) => Feedback.Error({ message: `${name} is taken. Try another one.` }),
});

export const code_feedback = EmailCode.$match({
  Typing: () => Feedback.None(),
  Checking: () => Feedback.None(),
  Confirmed: () => Feedback.Success({ message: "Email confirmed." }),
  Rejected: () => Feedback.Error({ message: "That code didn't match. Check the latest email from us." }),
});

export const passkey_label = (user_agent: string): string =>
  Match.value(user_agent).pipe(
    Match.when((agent) => agent.includes("iPhone"), () => "Set up Face ID"),
    Match.when((agent) => agent.includes("Macintosh"), () => "Set up Touch ID"),
    Match.when((agent) => agent.includes("Windows"), () => "Set up Windows Hello"),
    Match.orElse(() => "Create a passkey"),
  );
