import { Data, Match, Schema } from "effect";

export type Username = Data.TaggedEnum<{
  Empty: {};
  Malformed: {};
  Checking: { readonly name: string };
  Free: { readonly name: string };
  Taken: { readonly name: string };
  Refused: { readonly name: string };
}>;

export const Username = Data.taggedEnum<Username>();

export type EmailCode = Data.TaggedEnum<{
  Typed: { readonly digits: string };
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
  Failed: {};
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
  const name = input.trim().replace(/^@/, "").toLowerCase();
  return Match.value(name).pipe(
    Match.when("", () => Username.Empty()),
    Match.when(is_username, () => Username.Checking({ name })),
    Match.orElse(() => Username.Malformed()),
  );
};

export const name_missing = (display_name: string): boolean => display_name.trim() === "";

export const username_refused = Username.$is("Refused");

export const username_unusable = (username: Username): boolean =>
  Username.$is("Empty")(username) || Username.$is("Malformed")(username) || Username.$is("Taken")(username) || username_refused(username);

const username_rule = () => "Letters, numbers, - and _";

export const username_hint = (input: string, username: Username): string =>
  Username.$match(username, {
    Empty: username_rule,
    Malformed: () => (/^\s*@?[_-]/.test(input) ? "Start with a letter or number" : username_rule()),
    Checking: username_rule,
    Free: username_rule,
    Taken: () => "That username is taken",
    Refused: username_rule,
  });

export const details_done = (draft: Draft): boolean =>
  !name_missing(draft.display_name) &&
  Username.$is("Free")(draft.username) &&
  EmailCode.$is("Typed")(draft.code) &&
  is_code(draft.code.digits);

export const can_create = (draft: Draft): boolean => details_done(draft) && Passkey.$is("Ready")(draft.passkey);

export const underway = (creation: Creation): boolean =>
  Creation.$is("Creating")(creation) || Creation.$is("Created")(creation);

export const passkey_label = (user_agent: string): string =>
  Match.value(user_agent).pipe(
    Match.when((agent) => agent.includes("iPhone"), () => "Set up Face ID"),
    Match.when((agent) => agent.includes("Macintosh"), () => "Set up Touch ID"),
    Match.when((agent) => agent.includes("Windows"), () => "Set up Windows Hello"),
    Match.orElse(() => "Create a passkey"),
  );
