import { approval, Release, releases, valid_grants } from "./grants.ts";
import { describe_access, transcript } from "./protocol.ts";
export { describe_access } from "./protocol.ts";
import { utf8ToBytes as utf8 } from "@noble/hashes/utils.js";
import { Effect, Redacted, Schema } from "effect";
import {
  Box,
  decrypt,
  digest,
  encoded,
  encrypt,
  fingerprint,
  id,
  identity_id,
  key,
  sign,
  unwrap,
  verify,
  wrap,
  type Identity,
} from "./crypto.ts";
import { decode, denied, integrity, invalid } from "./error.ts";
import { validate_vault } from "./items.ts";
import { Access, counter, default_policy, member_role, type Vault } from "./model.ts";

const signature = encoded(6170, 6170);
export const Packet = Schema.Struct({
  version: Schema.Literal(1),
  access: Access,
  certificate: signature,
  revision: counter,
  author: fingerprint,
  keys: Schema.Array(Box).check(Schema.isBetweenLength(1, 64)),
  releases: Schema.Array(Release).check(Schema.isMaxLength(32)),
  ciphertext: encoded(38, 16000000),
  signature,
});
export type Packet = typeof Packet.Type;
export type Opened = { readonly packet: Packet; readonly vault: Vault };

export const owner_of = (access: Access) => access.members[0]!.profile.id;
const validate_access = (access: Access) =>
  Effect.gen(function* () {
    const checked = yield* decode(
      Access,
      access,
      "A vault needs an owner and up to 63 other members.",
    );
    const ids = new Set<string>();
    for (const [index, { profile, role }] of checked.members.entries()) {
      if (
        ids.has(profile.id) ||
        identity_id(profile) !== profile.id ||
        (role === "Owner") !== (index === 0)
      )
        return yield* integrity();
      ids.add(profile.id);
    }
    return checked;
  });

const purpose = (access: Access, revision: number) =>
  "vault/" + digest(describe_access(access)) + "/" + revision;

const seal = (
  user: Identity,
  vault: Vault,
  access: Access,
  revision: number,
  certificate: string,
) =>
  Effect.gen(function* () {
    const author = user.profile.id;
    const role = member_role(access, author);
    if (!role || role === "Viewer") return yield* denied("This vault is read-only.");
    const validated = yield* validate_vault(vault);
    const data = utf8(JSON.stringify(validated));
    if (data.length > 12000000)
      return yield* invalid(
        "This vault exceeds 12 MB. Move large attachments into a different vault.",
      );
    const context = purpose(access, revision);
    const payload = yield* Effect.acquireUseRelease(
      key,
      (secret) =>
        Effect.gen(function* () {
          const ciphertext = yield* encrypt(secret, context, data);
          const keys = yield* Effect.forEach(access.members, ({ profile }) =>
            wrap(profile.kem, context + "/" + profile.id, secret),
          );
          return { ciphertext, keys };
        }),
      (secret) =>
        Effect.sync(() => {
          secret.fill(0);
          data.fill(0);
        }),
    );
    const deliveries = yield* releases(user, access, validated, certificate, revision);
    const body = {
      version: 1 as const,
      access,
      certificate,
      revision,
      author,
      releases: deliveries,
      ...payload,
    };
    const signature = yield* sign(user, "revision", transcript(body));
    return { packet: { ...body, signature }, vault: validated };
  });

export const create_vault = (
  user: Identity,
  name: string,
  at: number,
  entries: Vault["entries"] = [],
  policy: Access["policy"] = default_policy,
) =>
  Effect.gen(function* () {
    const vault = yield* id;
    const access = yield* validate_access({
      vault,
      epoch: 1,
      approvals: [],
      policy,
      members: [{ role: "Owner", profile: user.profile }],
    });
    const certificate = yield* sign(user, "access", describe_access(access));
    const activity = [{ at, actor: user.profile.id, action: "Created vault", subject: name }];
    return yield* seal(
      user,
      { name: name.trim(), entries, activity, grants: [] },
      access,
      1,
      certificate,
    );
  });

export const revise = (user: Identity, previous: Packet, vault: Vault) =>
  seal(user, vault, previous.access, previous.revision + 1, previous.certificate);

export const change_access = (
  user: Identity,
  previous: Packet,
  vault: Vault,
  changes: Pick<Access, "members" | "policy">,
) =>
  Effect.gen(function* () {
    const access = yield* validate_access({
      ...previous.access,
      ...changes,
      approvals: vault.grants.map(approval),
      epoch: previous.access.epoch + 1,
    });
    if (owner_of(previous.access) !== user.profile.id || owner_of(access) !== user.profile.id) {
      return yield* denied("Only the owner can change vault access.");
    }
    const certificate = yield* sign(user, "access", describe_access(access));
    const retained =
      access.policy.credentials === previous.access.policy.credentials &&
      access.policy.factors === previous.access.policy.factors
        ? (vault.browsers ?? []).filter(
            (grant) =>
              member_role(access, grant.actor) === member_role(previous.access, grant.actor),
          )
        : [];
    return yield* seal(
      user,
      vault.browsers ? { ...vault, browsers: retained } : vault,
      access,
      previous.revision + 1,
      certificate,
    );
  });

export const inspect = (input: unknown, previous?: Packet) =>
  Effect.gen(function* () {
    const packet = yield* decode(Packet, input, "This version of Passwords can’t read the vault.");
    const { access, revision, author, certificate } = packet;
    yield* validate_access(access);
    if (access.epoch < 1 || revision < access.epoch || packet.keys.length !== access.members.length)
      return yield* integrity();
    if (previous) {
      const prior = previous.access;
      if (
        access.vault !== prior.vault ||
        owner_of(access) !== owner_of(prior) ||
        access.epoch < prior.epoch ||
        revision < previous.revision ||
        (access.epoch === prior.epoch && certificate !== previous.certificate) ||
        (revision === previous.revision && packet.signature !== previous.signature)
      ) {
        return yield* integrity("Passwords rejected a conflicting or older vault.");
      }
    }
    const writer = access.members.find(({ profile }) => profile.id === author);
    if (!writer || writer.role === "Viewer") return yield* integrity();
    yield* verify(access.members[0]!.profile, "access", describe_access(access), certificate);
    yield* verify(writer.profile, "revision", transcript(packet), packet.signature);
    return packet;
  });

export const open_vault = (user: Identity, input: unknown, previous?: Packet) =>
  Effect.gen(function* () {
    const packet = yield* inspect(input, previous);
    const index = packet.access.members.findIndex(({ profile }) => profile.id === user.profile.id);
    if (index === -1) return yield* denied("You don’t have access to this vault.");
    const context = purpose(packet.access, packet.revision);
    const data = yield* Effect.acquireUseRelease(
      unwrap(
        user.profile.kem,
        Redacted.value(user.decryption),
        context + "/" + user.profile.id,
        packet.keys[index]!,
      ),
      (secret) => decrypt(secret, context, packet.ciphertext),
      (secret) => Effect.sync(() => secret.fill(0)),
    );
    const text = new TextDecoder().decode(data);
    data.fill(0);
    const content = yield* decode(
      Schema.fromJsonString(Schema.Unknown),
      text,
      "Passwords couldn’t read this vault.",
    );
    const vault = yield* validate_vault(content);
    if (!valid_grants(packet.access, vault.grants)) return yield* integrity();
    return { packet, vault };
  });
