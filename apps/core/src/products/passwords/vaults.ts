import { Effect, Schema } from "effect";
import {
  deletion_message,
  describe_access,
  digest,
  identity_id,
  transcript,
  valid_signature,
} from "@artisanstreet/passwords/protocol";
import * as C from "../../contracts/passwords.ts";
import { DbTag, TxTag, db_run } from "../../services/deps.ts";
import { conflict, forbidden, internal, not_found } from "../../errors.ts";
import publish from "../../db/queries/passwords/publish.sql";
import withdraw from "../../db/queries/passwords/withdraw.sql";
import packet from "../../db/queries/passwords/packet.sql";
import current from "../../db/queries/passwords/current.sql";
import create from "../../db/queries/passwords/create.sql";
import update from "../../db/queries/passwords/update.sql";
import clear from "../../db/queries/passwords/clear.sql";
import member from "../../db/queries/passwords/member.sql";
import { load_profile } from "./devices.ts";
import deleted from "../../db/queries/passwords/deletion.sql";
import remove from "../../db/queries/passwords/remove.sql";

export const read = (profile_id: string, id: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const result = yield* db_run(() => packet.run(db, { profile_id, id }));
    if (!result) return yield* Effect.fail(not_found("vault not found"));
    return yield* Schema.decodeUnknown(Schema.parseJson(C.Packet))(result.packet).pipe(
      Effect.mapError(() => internal("vault unavailable")),
    );
  });

const valid = (actor: string, packet: typeof C.Packet.Type) => {
  const { access, revision, author, certificate, signature, keys } = packet;
  const owner = access.members[0]!.profile;
  const writer = access.members.find((member) => member.profile.id === author);
  return (
    author === actor &&
    new Set(access.approvals.map((g) => g.id)).size === access.approvals.length &&
    new Set(packet.releases.map((r) => r.id)).size === packet.releases.length &&
    packet.releases.every(
      (r) =>
        access.policy.credentials === "Always" &&
        access.approvals.some((g) => g.id === r.id && g.expires === r.expires),
    ) &&
    writer &&
    writer.role !== "Viewer" &&
    revision >= access.epoch &&
    keys.length === access.members.length &&
    new Set(access.members.map((member) => member.profile.id)).size === access.members.length &&
    access.members.every(
      ({ role, profile }, index) =>
        (role === "Owner") === (index === 0) && identity_id(profile) === profile.id,
    ) &&
    valid_signature(owner, "access", describe_access(access), certificate) &&
    valid_signature(writer.profile, "revision", transcript(packet), signature)
  );
};

export const deletion = (profile_id: string, id: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const proof = yield* db_run(() => deleted.run(db, { id, profile_id }));
    return { proof: proof ?? null };
  });

const prepare_write = (actor: string, input: typeof C.Write.Type) =>
  Effect.gen(function* () {
    const { packet, previous } = input;
    const proof = yield* Effect.try({
      try: () => valid(actor, packet),
      catch: () => forbidden("invalid vault signature"),
    });
    if (!proof) return yield* Effect.fail(forbidden("invalid vault signature"));
    const { access, revision, certificate, signature } = packet;
    const id = access.vault;
    const owner_id = access.members[0]!.profile.id;
    const change = {
      id,
      owner_id,
      revision,
      epoch: access.epoch,
      stamp: digest(signature),
      certificate_hash: digest(certificate),
      packet: JSON.stringify(packet),
    };
    return Effect.gen(function* () {
      const { db } = yield* DbTag;
      const prior = yield* db_run(() => current.run(db, { profile_id: actor, id }));
      if (prior && prior.stamp === change.stamp) return { id };
      if (prior) {
        if (prior.role === "Viewer" || prior.owner_id !== owner_id)
          return yield* Effect.fail(forbidden());
        if (prior.stamp !== previous || revision <= prior.revision || access.epoch < prior.epoch)
          return yield* Effect.fail(conflict("vault changed"));
        if (
          change.certificate_hash !== prior.certificate_hash &&
          (actor !== owner_id || access.epoch <= prior.epoch)
        ) {
          return yield* Effect.fail(forbidden("owner approval required"));
        }
        const changed = yield* db_run(() => update.run(db, { ...change, previous }));
        if (changed?.id !== id) return yield* Effect.fail(conflict("vault changed"));
      } else {
        if (previous !== null || owner_id !== actor)
          return yield* Effect.fail(not_found("vault not found"));
        const created = yield* db_run(() => create.run(db, change));
        if (created?.id !== id) return yield* Effect.fail(conflict("vault already exists"));
        if ((yield* deletion(owner_id, id)).proof)
          return yield* Effect.fail(conflict("vault was deleted"));
      }
      if (!prior || change.certificate_hash !== prior.certificate_hash) {
        yield* db_run(() => clear.run(db, { id }));
        for (const { profile, role } of access.members) {
          const inserted = yield* db_run(() =>
            member.run(db, { vault_id: id, profile_id: profile.id, role }),
          );
          if (inserted.length !== 1) return yield* Effect.fail(conflict("member unavailable"));
        }
      }
      for (const release of packet.releases) {
        const published = yield* db_run(() =>
          publish.run(db, {
            id: release.id,
            vault_id: id,
            revision,
            expires_at: new Date(release.expires).toISOString(),
            envelope: JSON.stringify(release),
          }),
        );
        if (published?.id !== release.id)
          return yield* Effect.fail(conflict("grant identifier unavailable"));
      }
      yield* db_run(() => withdraw.run(db, { vault_id: id, revision }));
      return { id };
    });
  });

export const write = (actor: string, input: typeof C.Write.Type) =>
  Effect.gen(function* () {
    const tx = yield* TxTag;
    return yield* tx.transaction(yield* prepare_write(actor, input));
  });

export const transfer = (actor: string, input: typeof C.Transfer.Type) =>
  Effect.gen(function* () {
    const source = input.source.packet;
    const target = input.target.packet;
    if (source.access.vault === target.access.vault)
      return yield* Effect.fail(conflict("choose different vaults"));
    const ordered =
      source.access.vault < target.access.vault
        ? ([input.source, input.target] as const)
        : ([input.target, input.source] as const);
    const first = yield* prepare_write(actor, ordered[0]);
    const second = yield* prepare_write(actor, ordered[1]);
    const tx = yield* TxTag;
    yield* tx.transaction(Effect.zipRight(first, second));
    return {
      source: { id: source.access.vault, stamp: digest(source.signature) },
      target: { id: target.access.vault, stamp: digest(target.signature) },
    };
  });

export const remove_vault = (profile_id: string, target: typeof C.Remove.Type) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const owner = yield* load_profile(profile_id);
    const valid = yield* Effect.try({
      try: () =>
        valid_signature(owner, "delete", deletion_message(profile_id, target), target.signature),
      catch: () => forbidden("invalid deletion signature"),
    });
    if (!valid) return yield* Effect.fail(forbidden("invalid deletion signature"));
    const removed = yield* db_run(() => remove.run(db, { ...target, profile_id }));
    if (removed.length !== 1 || removed[0]?.id !== target.id)
      return yield* Effect.fail(conflict("vault changed or not owned by you"));
    return { id: target.id };
  });
