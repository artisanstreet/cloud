import { Schema } from "effect";
import { engines, actions } from "@artisanstreet/passwords/editor/protocol";
import { Profile } from "../passwords.ts";
import { Base64url32 as fingerprint, MachineId, Rfc3339 } from "../v1.ts";

const encoded = (min: number, max: number) =>
  Schema.String.pipe(Schema.minLength(min), Schema.maxLength(max), Schema.pattern(/^[a-zA-Z0-9_-]+$/));
const signature = encoded(6170, 6170);
const revision = Schema.Int.pipe(Schema.between(1, 2147483647));
const engine = Schema.Literal(...engines);
export const Action = Schema.Literal(...actions);
export const Registration = Schema.Struct({ profile: Profile, signature });
export const Recovery = Schema.Struct({
  vault: Schema.UUID,
  previous: Schema.NullOr(fingerprint),
  next: Schema.NullOr(Registration),
});
export const Check = Schema.Struct({ id: fingerprint, stamp: fingerprint });
export const Request = Schema.Union(Registration, Check);
const Permission = Schema.Struct({
  vault: Schema.UUID,
  id: fingerprint,
  enabled: Schema.Boolean,
  revision,
  signature,
});

const Withdrawal = Schema.Struct({ vault: Schema.UUID, id: fingerprint, signature });
export const Access = Schema.Union(Permission, Withdrawal);

const recipient = Schema.Struct({
  id: fingerprint,
  box: Schema.Struct({ encapsulation: encoded(2091, 2091), body: encoded(80, 80) }),
});
export const Packet = Schema.Struct({
  version: Schema.Literal(1),
  vault: Schema.UUID,
  engine,
  revision,
  action: Action,
  author: Profile,
  keys: Schema.Array(recipient).pipe(Schema.maxItems(256)),
  ciphertext: Schema.NullOr(encoded(39, 49152)),
  signature,
});
export const Vault = Schema.Struct({
  id: Schema.UUID,
  owner: Schema.NullOr(Profile),
  recovery: Schema.NullOr(Profile),
  devices: Schema.Array(Schema.Struct({
    machine_id: MachineId,
    label: Schema.String,
    profile: Profile,
    enabled: Schema.Boolean,
    revision,
  })),
  entries: Schema.Array(Packet),
  history: Schema.Array(Schema.Struct({ engine, revision, action: Action, author: fingerprint, created_at: Rfc3339 })),
});
const Updated = Schema.Struct({ vault: Vault, stamp: fingerprint });
const Current = Schema.Struct({ unchanged: Schema.Literal(true) });
export const OwnerRequest = Schema.Struct({ stamp: Schema.NullOr(fingerprint) });
export const OwnerSync = Schema.Union(Updated, Current);
export const Sync = Schema.Union(Updated, Schema.Struct({ vault: Schema.Null }), Current);
