import { Schema } from "effect";
import { Crypto, uuid } from "@artisanstreet/passwords";

const username = Schema.String.check(Schema.isMaxLength(320));
const password = Schema.String.check(Schema.isBetweenLength(1, 2048));
export const Submission = Schema.Struct({
  username,
  password,
  previous: Schema.optionalKey(password),
});
export type Submission = typeof Submission.Type;

const PageState = Schema.Literals(["editing", "rejected", "challenge", "complete"]);
export type PageState = typeof PageState.Type;
export const Observation = Schema.Union([
  Schema.Struct({ ready: Schema.Literal(true) }),
  Schema.Struct({ account: username }),
  Schema.Struct({ login: Submission }),
  Schema.Struct({ outcome: PageState, attempt: uuid }),
]);
export type Observation = typeof Observation.Type;
export const Action = Schema.Literals(["save", "dismiss", "never"]);
export type Action = typeof Action.Type;
export const Decision = Schema.Struct({ action: Action, attempt: uuid });
export type Decision = typeof Decision.Type;

export const Target = Schema.Struct({
  vault: uuid,
  entry: Schema.NullOr(uuid),
  stamp: Crypto.fingerprint,
});
export type Target = typeof Target.Type;

export const Pending = Schema.TaggedUnion({
  Account: { username },
  Login: { submission: Submission },
  Offer: { submission: Submission, target: Target },
});
export type Pending = typeof Pending.Type;

export const Attempt = Schema.Struct({
  id: uuid,
  tab: Schema.Int,
  origin: Schema.String,
  owner: Crypto.fingerprint,
  document: Schema.String,
  expires: Schema.Int,
  stage: Schema.Literals(["account", "password", "challenge", "offer"]),
  sealed: Schema.String,
});
export type Attempt = typeof Attempt.Type;

export const Settings = Schema.Struct({
  enabled: Schema.Boolean,
  notify: Schema.Boolean,
  excluded: Schema.Array(Schema.String),
  vault: Schema.NullOr(uuid),
});
export type Settings = typeof Settings.Type;
