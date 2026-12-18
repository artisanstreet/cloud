import { Schema } from "effect";
import { AccountId, Base64url, Base64url32 } from "../v1.ts";

const revision = Schema.Int.pipe(Schema.between(1, 2147483647));
const cursor = Schema.Int.pipe(Schema.between(0, 2147483647));
const key = Base64url32;
const value = Base64url.pipe(Schema.minLength(39), Schema.maxLength(2796203));

export const Unlock = Schema.Struct({ version: Schema.Literal(1) });
export const Key = Schema.Struct({ account_id: AccountId, key: Base64url32 });
export const Pull = Schema.Struct({ after: cursor });
export const Entry = Schema.Struct({ key, revision, value: Schema.NullOr(value) });
export const Changes = Schema.Struct({
  account_id: AccountId,
  head: cursor,
  entries: Schema.Array(Entry),
});
export const Edit = Schema.Struct({ key, previous: cursor, value: Schema.NullOr(value) });
export const Push = Schema.Struct({
  entries: Schema.Array(Edit).pipe(Schema.minItems(1), Schema.maxItems(64)),
});
export const Outcome = Schema.Struct({ key, revision: Schema.NullOr(revision) });
export const Pushed = Schema.Struct({ results: Schema.Array(Outcome) });
