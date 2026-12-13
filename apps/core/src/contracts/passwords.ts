import { Schema } from "effect";
import {
  LoginRequestId,
  OauthFlowId,
  AccountId,
  Base64url32 as fingerprint,
  Rfc3339,
} from "./v1.ts";

const encoded = (min: number, max: number) =>
  Schema.String.pipe(
    Schema.minLength(min),
    Schema.maxLength(max),
    Schema.pattern(/^[a-zA-Z0-9_-]+$/),
  );
const label = Schema.String.pipe(
  Schema.minLength(1),
  Schema.maxLength(120),
  Schema.pattern(/^[^\x00-\x1F\x7F]+$/),
);
const uuid = Schema.UUID;
const counter = Schema.Int.pipe(Schema.between(1, 2147483647));
const kem = encoded(2091, 2091);
const signature = encoded(6170, 6170);
const expires = Schema.Int.pipe(Schema.between(1, 8640000000000000));
const permission = Schema.Literal("Never", "Ask", "Always");
const role = Schema.Literal("Owner", "Editor", "Viewer");
const box = Schema.Struct({ encapsulation: kem, body: encoded(38, 16000000) });
export const Profile = Schema.Struct({ id: fingerprint, kem, signer: encoded(3456, 3456) });
export const Account = Schema.Struct({
  id: AccountId,
  email: Schema.String,
  profile_id: Schema.NullOr(fingerprint),
});
const action = Schema.Literal("enable", "disable", "email", "google", "github");
export const Challenge = Schema.Struct({
  id: fingerprint,
  device_id: uuid,
  action,
  email: Schema.String,
  requester: label,
  country: Schema.NullOr(Schema.String),
  expires_at: Rfc3339,
  factor_id: Schema.NullOr(fingerprint),
  recovery_hash: Schema.NullOr(fingerprint),
});
export const Phone = Schema.Struct({
  device: Schema.NullOr(uuid),
  challenge: Schema.NullOr(Challenge),
});
export const PhoneSetup = Schema.Union(
  Schema.Struct({ action: Schema.Literal("enable"), device: uuid, recovery_hash: fingerprint }),
  Schema.Struct({ action: Schema.Literal("disable"), device: uuid }),
);
export const PhoneAnswer = Schema.Struct({
  id: fingerprint,
  signature: Schema.NullOr(signature),
  key: Schema.NullOr(Profile),
});
export const Progress = Schema.Struct({
  id: fingerprint,
  state: Schema.Literal("pending", "declined", "approved", "expired", "consumed"),
  expires_at: Rfc3339,
});
export const PhoneLogin = Schema.Struct({
  id: Schema.Union(LoginRequestId, OauthFlowId),
  secret: fingerprint,
});
export const PhoneLoginResult = Schema.Struct({
  active: Schema.NullOr(Schema.Struct({ ...Progress.fields, label, totp_enabled: Schema.Boolean })),
});

export const Enroll = Schema.Struct({
  profile: Profile,
  device: uuid,
  label,
  credential_hash: fingerprint,
  signature,
});
export const Authorization = Schema.Struct({ id: fingerprint, label });
export const Linking = Schema.Struct({
  device: uuid,
  label,
  credential_hash: fingerprint,
  profile_id: fingerprint,
  verifier: fingerprint,
});
export const Approval = Schema.Struct({ account: Schema.NullOr(Account) });
export const Connect = Schema.Struct({ ...Enroll.fields, verifier: fingerprint });
export const Device = Schema.Struct({
  id: uuid,
  label,
  created_at: Rfc3339,
  last_seen_at: Rfc3339,
});
export const Lookup = Schema.Struct({ id: fingerprint });
export const Target = Schema.Struct({ id: uuid });
export const Remove = Schema.Struct({ id: uuid, stamp: fingerprint, revision: counter, signature });
export const Deletion = Schema.Struct({ proof: Schema.NullOr(Remove) });
export const Receipt = Schema.Struct({ id: uuid });
export const Status = Schema.Struct({
  device: uuid,
  profile_id: fingerprint,
  devices: Schema.Array(Device),
  usage: Schema.Array(
    Schema.Struct({ id: fingerprint, last_used_at: Schema.NullOr(Rfc3339), uses: Schema.Int }),
  ),
  vaults: Schema.Array(
    Schema.Struct({ id: uuid, owner_id: fingerprint, revision: counter, stamp: fingerprint }),
  ),
});
export const Release = Schema.Struct({ id: fingerprint, expires, box });
export const Mailbox = Schema.Struct({ recipient: kem });
export const Waiting = Schema.Array(Lookup);
export const Claim = Schema.Struct({ credential: fingerprint });
export const Packet = Schema.Struct({
  version: Schema.Literal(1),
  access: Schema.Struct({
    vault: uuid,
    approvals: Schema.Array(Schema.Struct({ id: fingerprint, scope: fingerprint, expires })).pipe(
      Schema.maxItems(32),
    ),
    epoch: counter,
    policy: Schema.Struct({ credentials: permission, factors: permission }),
    members: Schema.Array(Schema.Struct({ profile: Profile, role })).pipe(
      Schema.minItems(1),
      Schema.maxItems(64),
    ),
  }),
  certificate: signature,
  revision: counter,
  author: fingerprint,
  keys: Schema.Array(Schema.Struct({ encapsulation: kem, body: encoded(80, 80) })).pipe(
    Schema.minItems(1),
    Schema.maxItems(64),
  ),
  releases: Schema.Array(Release).pipe(Schema.maxItems(32)),
  ciphertext: encoded(38, 16000000),
  signature,
});
export const Write = Schema.Struct({ previous: Schema.NullOr(fingerprint), packet: Packet });
const Revision = Schema.Struct({ previous: fingerprint, packet: Packet });
export const Transfer = Schema.Struct({ source: Revision, target: Revision });
const Published = Schema.Struct({ id: uuid, stamp: fingerprint });
export const Transferred = Schema.Struct({ source: Published, target: Published });
export const Exchange = Schema.Struct({
  id: fingerprint,
  recipient: kem,
  credential_hash: fingerprint,
  intent: Schema.String.pipe(Schema.minLength(1), Schema.maxLength(1500000)),
});
export const Decision = Schema.Struct({
  id: fingerprint,
  response: Schema.NullOr(box),
  device: Schema.NullOr(Schema.Struct({ id: uuid, label })),
});
export const Poll = Schema.Struct({ id: fingerprint, credential: fingerprint });
export const Reply = Schema.Struct({ response: Schema.NullOr(box), revoked: Schema.Boolean });
