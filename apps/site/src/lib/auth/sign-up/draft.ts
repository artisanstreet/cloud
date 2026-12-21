import {
  ApiFailure,
  type PasskeyAttestation,
  type PasskeyRegisterOptionsResp,
} from "@artisanstreet/core-client";
import { Data, Match, Schema } from "effect";

export type Username = Data.TaggedEnum<{
  Empty: {};
  Malformed: {};
  Checking: { readonly name: string };
  Free: { readonly name: string };
  Taken: { readonly name: string };
  Unchecked: {};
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
  Verifying: {};
  Retry: { readonly options: PasskeyRegisterOptionsResp };
  Asking: { readonly options: PasskeyRegisterOptionsResp };
  Ready: { readonly request_id: string; readonly credential: PasskeyAttestation };
  Expired: {};
}>;

export const Passkey = Data.taggedEnum<Passkey>();

export type Creation = Data.TaggedEnum<{
  Waiting: {};
  Creating: {};
  SettingUp: {};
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
  Username.$is("Empty")(username) ||
  Username.$is("Malformed")(username) ||
  Username.$is("Taken")(username) ||
  Username.$is("Unchecked")(username) ||
  username_refused(username);

const username_rule = () => "Letters, numbers, - and _";

export const username_hint = (input: string, username: Username): string =>
  Username.$match(username, {
    Empty: username_rule,
    Malformed: () => (/^\s*@?[_-]/.test(input) ? "Start with a letter or number" : username_rule()),
    Checking: username_rule,
    Free: username_rule,
    Taken: () => "That username is taken",
    Unchecked: () => "Edit your username to try again",
    Refused: username_rule,
  });

export const details_done = (draft: Draft): boolean =>
  !name_missing(draft.display_name) &&
  Username.$is("Free")(draft.username) &&
  EmailCode.$is("Typed")(draft.code) &&
  is_code(draft.code.digits);

export const can_create = (draft: Draft): boolean =>
  details_done(draft) && Passkey.$is("Ready")(draft.passkey);

export const underway = (creation: Creation): boolean =>
  Creation.$is("Creating")(creation) ||
  Creation.$is("Created")(creation) ||
  Creation.$is("SettingUp")(creation);

export type RegistrationFailure = Data.TaggedEnum<{
  WrongCode: {};
  Existing: {};
  Expired: {};
  Retry: {};
}>;
export const RegistrationFailure = Data.taggedEnum<RegistrationFailure>();

export type SubmissionFailure = Data.TaggedEnum<{
  UsernameTaken: {};
  Existing: {};
  Expired: {};
  Retry: {};
}>;
export const SubmissionFailure = Data.taggedEnum<SubmissionFailure>();

export const registration_failure = (error: unknown): RegistrationFailure =>
  error instanceof ApiFailure
    ? Match.value(error.status).pipe(
        Match.when(401, () => RegistrationFailure.WrongCode()),
        Match.when(409, () => RegistrationFailure.Existing()),
        Match.when(410, () => RegistrationFailure.Expired()),
        Match.orElse(() => RegistrationFailure.Retry()),
      )
    : RegistrationFailure.Retry();

export const submission_failure = (error: unknown): SubmissionFailure =>
  error instanceof ApiFailure
    ? Match.value(error.status).pipe(
        Match.when(403, () => SubmissionFailure.Existing()),
        Match.when(409, () => SubmissionFailure.UsernameTaken()),
        Match.whenOr(401, 410, () => SubmissionFailure.Expired()),
        Match.orElse(() => SubmissionFailure.Retry()),
      )
    : SubmissionFailure.Retry();
