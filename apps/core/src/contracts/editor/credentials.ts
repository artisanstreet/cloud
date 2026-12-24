import { Schema } from "effect";
import { AccountId, Base64url, Base64url32 } from "../v1.ts";

const revision = Schema.Int.pipe(Schema.between(1, 2147483647));
const seat = Schema.String.pipe(Schema.pattern(/^(primary|[0-9a-f]{12})$/));
const slot = {
  engine: Schema.Literal("claude", "codex", "opencode", "antigravity"),
  seat,
};
const credential = Base64url.pipe(Schema.minLength(39), Schema.maxLength(349526));

export const List = Schema.Struct({ version: Schema.Literal(1) });
export const Key = Schema.Struct({ account_id: AccountId, key: Base64url32 });
export const Entry = Schema.Struct({ ...slot, revision, available: Schema.Boolean });
export const Catalog = Schema.Struct({ account_id: AccountId, entries: Schema.Array(Entry) });
export const Read = Schema.Struct({ ...slot, revision });
export const Released = Schema.Struct({ credential });
export const Write = Schema.Struct({
  ...slot,
  previous: Schema.Int.pipe(Schema.between(0, 2147483646)),
  credential: Schema.NullOr(credential),
});
export const Receipt = Schema.Struct({ revision });
export const Lease = Schema.Struct({ granted: Schema.Boolean });
