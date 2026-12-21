import { Data, Match, Option, Schema } from "effect";
import { SecondFactor, type PhoneLoginResult } from "@artisanstreet/core-client";
import { match_of } from "@artisanstreet/passwords/matching";

export type Way = Data.TaggedEnum<{
  Phone: {};
  Authenticator: {};
  Recovery: {};
  PhoneRecovery: {};
}>;

export const Way = Data.taggedEnum<Way>();

export interface Enrolled {
  readonly phone: boolean;
  readonly authenticator: boolean;
}

const ways_of = ({ phone, authenticator }: Enrolled): ReadonlyArray<Way> =>
  phone
    ? [Way.Phone(), ...(authenticator ? [Way.Authenticator()] : []), Way.PhoneRecovery()]
    : [Way.Authenticator(), Way.Recovery()];

export const other_ways = (current: Way, enrolled: Enrolled): ReadonlyArray<Way> =>
  ways_of(enrolled).filter((way) => way._tag !== current._tag);

export const way_label = Way.$match({
  Phone: () => "Use your phone",
  Authenticator: () => "Use your authenticator",
  Recovery: () => "Use a recovery code",
  PhoneRecovery: () => "Use a recovery code",
});

export const code_length = 6;
export const recovery_length = 12;

const matches = (pattern: RegExp) => Schema.is(Schema.String.check(Schema.isPattern(pattern)));

const is_code = matches(/^[0-9]{6}$/);
const is_recovery_code = matches(/^[A-Za-z0-9_-]{12}$/);

export const factor_of = (way: Way, input: string): Option.Option<SecondFactor> => {
  const code = input.trim();
  return Way.$match(way, {
    Phone: () => Option.none<SecondFactor>(),
    Authenticator: () => (is_code(code) ? Option.some(SecondFactor.Totp({ code })) : Option.none()),
    Recovery: () =>
      is_recovery_code(code) ? Option.some(SecondFactor.Recovery({ code })) : Option.none(),
    PhoneRecovery: () =>
      code === "" ? Option.none() : Option.some(SecondFactor.Recovery({ code })),
  });
};

export const rejected_message = Way.$match({
  Phone: () => "This approval is no longer available. Start a new sign-in.",
  Authenticator: () =>
    "That code didn't match. Codes refresh every 30 seconds, so try the latest one.",
  Recovery: () => "That recovery code didn't work. Each one only works once, so try another.",
  PhoneRecovery: () => "That recovery code didn't work. Check it and try again.",
});

type Request = NonNullable<PhoneLoginResult["active"]>;

export type PhoneStep = Data.TaggedEnum<{
  Requesting: {};
  Unreachable: {};
  Waiting: { readonly number: number; readonly device: string };
  Approved: { readonly id: string };
  Declined: {};
  Expired: {};
}>;

export const PhoneStep = Data.taggedEnum<PhoneStep>();

export const phone_step_of = (active: Request | null): PhoneStep =>
  active === null
    ? PhoneStep.Unreachable()
    : Match.value(active.state).pipe(
        Match.when("pending", () =>
          PhoneStep.Waiting({ number: match_of(active.id).answer, device: active.label }),
        ),
        Match.when("approved", () => PhoneStep.Approved({ id: active.id })),
        Match.when("declined", () => PhoneStep.Declined()),
        Match.whenOr("expired", "consumed", () => PhoneStep.Expired()),
        Match.exhaustive,
      );

const asks = () => true;
const settled = () => false;

export const still_asking = PhoneStep.$match({
  Requesting: asks,
  Unreachable: asks,
  Waiting: asks,
  Approved: settled,
  Declined: settled,
  Expired: settled,
});
