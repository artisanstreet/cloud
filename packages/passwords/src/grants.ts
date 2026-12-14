import { Effect, Redacted, Schema } from "effect";
import { utf8ToBytes as utf8 } from "@noble/hashes/utils.js";
import { base64urlnopad as base64 } from "@scure/base";
import { Access, Grant, Secret, counter, permission, uuid, type Vault } from "./model.ts";
import {
  Box,
  type Identity,
  digest,
  encoded,
  fingerprint,
  identity_id,
  project_keys,
  sign,
  unwrap,
  verify,
  wrap,
} from "./crypto.ts";
import { denied, invalid, integrity, decode } from "./error.ts";
import { describe_access } from "./protocol.ts";
import { blocked_variable } from "./project.ts";

export const Release = Schema.Struct({ id: fingerprint, expires: counter, box: Box });
export type Release = typeof Release.Type;
const signed = Schema.Struct({ data: Schema.String, signature: encoded(6170, 6170) });
const delivery = Schema.Struct({
  access: Access,
  author: fingerprint,
  certificate: encoded(6170, 6170),
  revision: counter,
  grant: Grant,
  secrets: Schema.Array(Secret),
});
export const License = Schema.Struct({
  key: fingerprint,
  owner: fingerprint,
  vault: uuid,
  scope: fingerprint,
  revision: counter,
  expires: counter,
});
export type License = typeof License.Type;

export const approval = (grant: Grant) => ({
  id: grant.id,
  expires: grant.expires,
  scope: digest(
    JSON.stringify([
      grant.id,
      grant.recipient,
      grant.project,
      grant.environment,
      grant.agent,
      grant.thread,
      grant.issued,
      grant.expires,
      grant.entries.map(({ id, variable }) => [id, variable]),
    ]),
  ),
});

export const valid_grants = (access: Access, grants: readonly Grant[]) => {
  if (
    access.approvals.length !== grants.length ||
    new Set(grants.map((g) => g.id)).size !== grants.length
  )
    return false;
  return grants.every((grant, i) => {
    const expected = approval(grant);
    const allowed = access.approvals[i]!;
    return (
      allowed.scope === expected.scope &&
      allowed.id === grant.id &&
      allowed.expires === grant.expires
    );
  });
};

export const available = (access: Access, vault: Vault, grant: Grant, now: number) => {
  if (grant.expires <= now || access.policy.credentials !== "Always") return [];
  const eligible = grant.entries.flatMap(({ id, variable }) => {
    const entry = vault.entries.find((item) => item.id === id);
    const item = entry?.fields.content;
    return item?._tag === "Secret" &&
      entry &&
      entry.trashed === null &&
      item.variable === variable &&
      item.project === grant.project &&
      item.environment === grant.environment &&
      !blocked_variable.test(variable) &&
      permission(access.policy, entry, "credentials") === "Always"
      ? [item]
      : [];
  });
  return eligible.length === grant.entries.length ? eligible : [];
};

const purpose = (id: string) => "project/release/" + id;
export const releases = (
  user: Identity,
  access: Access,
  vault: Vault,
  certificate: string,
  revision: number,
) =>
  Effect.gen(function* () {
    if (!valid_grants(access, vault.grants))
      return yield* integrity("Only the owner can change project grants.");
    const output: Release[] = [];
    let total = 0;
    for (const grant of vault.grants) {
      const secrets = available(access, vault, grant, Date.now());
      if (!secrets.length) continue;
      const data = JSON.stringify({
        access,
        author: user.profile.id,
        certificate,
        revision,
        grant,
        secrets,
      });
      const signature = yield* sign(user, purpose(grant.id), data);
      const bytes = utf8(JSON.stringify({ data, signature }));
      total += bytes.length;
      if (total > 5000000)
        return yield* invalid("Reduce the number or size of active project grants.");
      const box = yield* wrap(grant.recipient, purpose(grant.id), bytes).pipe(
        Effect.ensuring(Effect.sync(() => bytes.fill(0))),
      );
      output.push({ id: grant.id, expires: grant.expires, box });
    }
    return output;
  });

export const open_release = (license: License, release: Release, now: number) =>
  Effect.gen(function* () {
    if (license.expires <= now || release.expires !== license.expires)
      return yield* denied("This project grant expired. Request access again.");
    const client = project_keys(base64.decode(license.key));
    const id = digest(Redacted.value(client.credential));
    if (release.id !== id) return yield* integrity();
    const secret = Redacted.value(client.secret);
    const bytes = yield* unwrap(client.recipient, secret, purpose(id), release.box).pipe(
      Effect.ensuring(Effect.sync(() => secret.fill(0))),
    );
    const raw = new TextDecoder().decode(bytes);
    bytes.fill(0);
    const { data, signature } = yield* decode(
      Schema.fromJsonString(signed),
      raw,
      "Invalid project release.",
    );
    const { access, author, certificate, revision, grant, secrets } = yield* decode(
      Schema.fromJsonString(delivery),
      data,
      "Unreadable project release.",
    );
    const owner = access.members[0]!;
    const signer = access.members.find((m) => m.profile.id === author);
    const descriptor = approval(grant);
    if (
      access.vault !== license.vault ||
      revision < license.revision ||
      owner.role !== "Owner" ||
      owner.profile.id !== license.owner ||
      identity_id(owner.profile) !== license.owner ||
      !signer ||
      signer.role === "Viewer" ||
      identity_id(signer.profile) !== author ||
      grant.recipient !== client.recipient ||
      grant.id !== id ||
      grant.expires !== license.expires ||
      descriptor.scope !== license.scope ||
      access.policy.credentials !== "Always" ||
      !access.approvals.some(
        (item) =>
          item.id === id && item.scope === descriptor.scope && item.expires === grant.expires,
      )
    )
      return yield* integrity();
    yield* verify(owner.profile, "access", describe_access(access), certificate);
    yield* verify(signer.profile, purpose(id), data, signature);
    if (
      secrets.length !== grant.entries.length ||
      secrets.some(
        (value, index) =>
          value.project !== grant.project ||
          value.environment !== grant.environment ||
          value.variable !== grant.entries[index]?.variable ||
          blocked_variable.test(value.variable),
      )
    )
      return yield* integrity();
    return { secrets, grant, revision };
  });

export const encode_license = (license: License) =>
  "ASTP1-" + base64.encode(utf8(JSON.stringify(license)));
export const parse_license = (raw: string) =>
  Effect.gen(function* () {
    if (!raw.startsWith("ASTP1-") || !/^[0-9A-Za-z_-]{20,2048}$/.test(raw.slice(6)))
      return yield* invalid("Invalid project grant.");
    const body = yield* Effect.try(() =>
      new TextDecoder().decode(base64.decode(raw.slice(6))),
    ).pipe(Effect.orElseSucceed(() => ""));
    return yield* decode(Schema.fromJsonString(License), body, "Invalid project grant.");
  });
