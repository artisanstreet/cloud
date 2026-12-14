import { Schema } from "effect";
import { Public, fingerprint, encoded } from "./crypto.ts";

export const uuid = Schema.String.check(Schema.isUUID(4));
export const counter = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const name = Schema.String.check(Schema.isBetweenLength(1, 256));
const short = Schema.String.check(Schema.isMaxLength(2048));
const text = Schema.String.check(Schema.isMaxLength(262144));
export const Permission = Schema.Literals(["Never", "Ask", "Always"]);
export type Permission = typeof Permission.Type;
export const Policy = Schema.Struct({ credentials: Permission, factors: Permission });
export type Policy = typeof Policy.Type;
export const default_policy: Policy = { credentials: "Ask", factors: "Ask" };
export const Member = Schema.Struct({
  profile: Public,
  role: Schema.Literals(["Owner", "Editor", "Viewer"]),
});
export type Member = typeof Member.Type;
export const Approval = Schema.Struct({ id: fingerprint, scope: fingerprint, expires: counter });
export const Grant = Schema.Struct({
  id: fingerprint,
  recipient: encoded(2091, 2091),
  project: name,
  environment: name,
  agent: name,
  thread: name,
  issued: counter,
  expires: counter,
  entries: Schema.Array(Schema.Struct({ id: uuid, variable: name })).check(
    Schema.isBetweenLength(1, 128),
  ),
});
export type Grant = typeof Grant.Type;
export const Access = Schema.Struct({
  approvals: Schema.Array(Approval).check(Schema.isMaxLength(32)),
  vault: uuid,
  epoch: counter,
  policy: Policy,
  members: Schema.Array(Member).check(Schema.isBetweenLength(1, 64)),
});
export type Access = typeof Access.Type;

const timing = {
  digits: Schema.Literals([6, 7, 8]),
  period: Schema.Int.check(Schema.isBetween({ minimum: 5, maximum: 300 })),
};
export const Authenticator = Schema.Struct({ id: uuid, owner: fingerprint, ...timing });
export type Authenticator = typeof Authenticator.Type;
export const Otp = Schema.Struct({
  seed: short,
  algorithm: Schema.Literals(["SHA1", "SHA256", "SHA512"]),
  ...timing,
});
export type Otp = typeof Otp.Type;

export const Content = Schema.TaggedUnion({
  Login: {
    website: short,
    username: short,
    password: text,
    otp: Schema.NullOr(Otp),
    authenticator: Schema.optionalKey(Authenticator),
  },
  Note: {},
  Card: { holder: short, number: short, expiry: short, code: short },
  Identity: {
    name: short,
    email: short,
    phone: short,
    address: short,
    city: short,
    region: short,
    postal: short,
    country: short,
  },
  Secret: {
    project: name,
    environment: name,
    variable: name,
    value: text,
    format: Schema.Literals(["string", "json"]),
  },
  Passkey: { rp: name, username: short, credential: short, handle: short, private_key: short },
});
export type Content = typeof Content.Type;
export const { Login, Note, Card, Identity: Contact, Secret, Passkey } = Content.cases;
export type Login = typeof Login.Type;
export type Secret = typeof Secret.Type;
export const Attachment = Schema.Struct({
  name,
  data: Schema.String.check(Schema.isMaxLength(8000000)),
});
export const Fields = Schema.Struct({
  title: name,
  notes: text,
  content: Content,
  tags: Schema.Array(name).check(Schema.isMaxLength(100)),
  policy: Schema.NullOr(Policy),
  attachments: Schema.Array(Attachment).check(Schema.isMaxLength(20)),
});
export type Fields = typeof Fields.Type;
export const Entry = Schema.Struct({
  id: uuid,
  fields: Fields,
  favorite: Schema.Boolean,
  created: counter,
  updated: counter,
  trashed: Schema.NullOr(counter),
  history: Schema.Array(Schema.Struct({ at: counter, fields: Fields })).check(
    Schema.isMaxLength(20),
  ),
});
export type Entry = typeof Entry.Type;
export const BrowserGrant = Schema.Struct({
  id: fingerprint,
  actor: fingerprint,
  device: uuid,
  agent: name,
  thread: name,
  site: short,
  entry: uuid,
  credentials: Schema.Boolean,
  factors: Schema.Boolean,
  expires: counter,
});
export type BrowserGrant = typeof BrowserGrant.Type;
export const Event = Schema.Struct({
  at: counter,
  actor: fingerprint,
  action: name,
  subject: short,
});
export type Event = typeof Event.Type;
export const Vault = Schema.Struct({
  name,
  entries: Schema.Array(Entry),
  grants: Schema.Array(Grant).check(Schema.isMaxLength(32)),
  browsers: Schema.optionalKey(Schema.Array(BrowserGrant).check(Schema.isMaxLength(64))),
  activity: Schema.Array(Event).check(Schema.isMaxLength(500)),
});
export type Vault = typeof Vault.Type;

export const Project = Schema.Struct({
  id: uuid,
  name,
  environments: Schema.Array(name),
});
export type Project = typeof Project.Type;

export const fields = (
  title: string,
  content: Content,
  notes = "",
  tags: readonly string[] = [],
): Fields => ({ title, content, notes, tags, attachments: [], policy: null });

export const permission = (policy: Policy, entry: Entry, action: keyof Policy): Permission => {
  const ceiling = policy[action];
  const local = entry.fields.policy?.[action] ?? ceiling;
  if (ceiling === "Never" || local === "Never") return "Never";
  if (ceiling === "Ask" || local === "Ask") return "Ask";
  return "Always";
};

export const member_role = (access: Access, user: string) =>
  access.members.find((member) => member.profile.id === user)?.role;
