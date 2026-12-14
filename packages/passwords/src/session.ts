import { Effect, Schema } from "effect";
import { Connection, Head, type Api, type Status } from "./api.ts";
import {
  Lock,
  fingerprint,
  id,
  open_private,
  seal_private,
  sign,
  verify,
  type Identity,
} from "./crypto.ts";
import {
  type Opened,
  Packet,
  change_access,
  create_vault,
  open_vault,
  owner_of,
  revise,
} from "./envelope.ts";
import { Conflict, decode, denied, integrity, invalid } from "./error.ts";
import { change_vault, Change } from "./items.ts";
import { type Access, type Entry, type Vault, uuid, member_role } from "./model.ts";
import { History, recent_observations } from "./review.ts";
import { deletion_message, digest } from "./protocol.ts";

export const Preferences = Schema.Struct({
  connection: Schema.NullOr(Connection),
  auto_lock: Schema.Literals([1, 5, 15, 30, 60]),
  accepted: Schema.Array(Schema.Struct({ id: uuid, owner: fingerprint })),
  hidden: Schema.Array(uuid),
  observations: Schema.optional(History),
  applications: Schema.optional(
    Schema.Array(
      Schema.Struct({ package: Schema.String, certificate: fingerprint, vault: uuid, entry: uuid }),
    ),
  ),
});
export type Preferences = typeof Preferences.Type;
export const Snapshot = Schema.Struct({
  format: Schema.Literal("artisan-passwords-v1"),
  version: uuid,
  lock: Lock,
  preferences: Schema.String,
  vaults: Schema.Array(Schema.Struct({ packet: Packet, base: Schema.NullOr(Head) })),
});
export type Snapshot = typeof Snapshot.Type;

export type Local = Opened & { readonly base: Head | null };
export interface Session {
  readonly user: Identity;
  readonly lock: Lock;
  readonly preferences: Preferences;
  readonly vaults: readonly Local[];
  readonly status: Status | null;
}

export const head = (packet: Packet): Head => ({
  id: packet.access.vault,
  owner_id: owner_of(packet.access),
  revision: packet.revision,
  stamp: digest(packet.signature),
});

export const changed = (local: Local) => local.base?.stamp !== digest(local.packet.signature);

export const trusted = (session: Session, vault: Opened) =>
  owner_of(vault.packet.access) === session.user.profile.id ||
  session.preferences.accepted.some(
    (a) => a.id === vault.packet.access.vault && a.owner === owner_of(vault.packet.access),
  );

export const find_vault = (session: Session, id: string) =>
  session.vaults.find((vault) => vault.packet.access.vault === id);

export const replace_vault = (session: Session, vault: Local): Session => ({
  ...session,
  vaults: session.vaults.map((current) =>
    current.packet.access.vault === vault.packet.access.vault ? vault : current,
  ),
});

export const add_vault = (
  session: Session,
  name: string,
  now: number,
  entries: readonly Entry[] = [],
) =>
  Effect.gen(function* () {
    const opened = yield* create_vault(session.user, name, now, entries);
    return { ...session, vaults: [...session.vaults, { ...opened, base: null }] };
  });

export const initial_session = (
  user: Identity,
  lock: Lock,
  connection: Connection | null = null,
): Session => ({
  user,
  lock,
  vaults: [],
  preferences: { connection, auto_lock: 5, accepted: [], hidden: [] },
  status: null,
});

export const snapshot = (session: Session) =>
  Effect.gen(function* () {
    const version = yield* id;
    const vaults = session.vaults.map(({ packet, base }) => ({ packet, base }));
    const manifest = JSON.stringify([
      version,
      session.lock,
      vaults.map(({ packet, base }) => [packet.signature, base?.stamp, base?.revision]),
    ]);
    const preferences = yield* seal_private(
      session.user,
      "manifest/" + digest(manifest),
      JSON.stringify({
        ...session.preferences,
        observations: recent_observations(session.preferences.observations ?? [], Date.now()),
      }),
    );
    return Snapshot.make({
      format: "artisan-passwords-v1",
      version,
      lock: session.lock,
      preferences,
      vaults,
    });
  });

export const disconnect = (session: Session): Session => ({
  ...session,
  status: null,
  preferences: { ...session.preferences, connection: null },
});
export const detached = (session: Session): Session => {
  const local = disconnect(session);
  return { ...local, preferences: { ...local.preferences, applications: [], observations: [] } };
};
export const backup = (session: Session) => snapshot(detached(session));

export const preferences_of = (user: Identity, stored: Snapshot) =>
  Effect.gen(function* () {
    const { version, lock, vaults } = stored;
    if (user.profile.id !== lock.owner)
      return yield* denied("That recovery key belongs to a different account.");
    const manifest = JSON.stringify([
      version,
      lock,
      vaults.map(({ packet, base }) => [packet.signature, base?.stamp, base?.revision]),
    ]);
    const text = yield* open_private(user, "manifest/" + digest(manifest), stored.preferences);
    const preferences = yield* decode(
      Schema.fromJsonString(Preferences),
      text,
      "Passwords couldn’t read the device settings.",
    );
    return preferences;
  });

export const restore = (user: Identity, stored: Snapshot) =>
  Effect.gen(function* () {
    const preferences = yield* preferences_of(user, stored);
    const { vaults, lock } = stored;
    const opened = yield* Effect.forEach(vaults, ({ packet, base }) =>
      Effect.gen(function* () {
        const local = yield* open_vault(user, packet);
        if (
          base &&
          (base.id !== packet.access.vault ||
            base.owner_id !== owner_of(packet.access) ||
            base.revision > packet.revision)
        )
          return yield* integrity();
        return { ...local, base };
      }),
    );
    return { ...initial_session(user, lock), preferences, vaults: opened };
  });

export const edit = (
  session: Session,
  id: string,
  change: Change,
  now: number,
  access?: Pick<Access, "members" | "policy">,
) =>
  Effect.gen(function* () {
    const local = find_vault(session, id);
    if (!local || !trusted(session, local)) return yield* denied("Choose a trusted vault first.");
    const vault = yield* change_vault(
      local.vault,
      local.packet.access,
      session.user.profile.id,
      now,
      change,
    );
    const changes =
      change._tag === "Grants" ||
      (change._tag === "RevokeAgents" && owner_of(local.packet.access) === session.user.profile.id)
        ? local.packet.access
        : access;
    const saved = yield* changes
      ? change_access(session.user, local.packet, vault, changes)
      : revise(session.user, local.packet, vault);
    return replace_vault(session, { ...saved, base: local.base });
  });

export const revocable = (session: Session, now: number) =>
  session.vaults.filter((local) => {
    if (!trusted(session, local)) return false;
    const actor = session.user.profile.id;
    const role = member_role(local.packet.access, actor);
    if (!role || role === "Viewer") return false;
    return (
      (role === "Owner" && local.vault.grants.length > 0) ||
      !!local.vault.browsers?.some(
        (grant) => grant.expires > now && (role === "Owner" || grant.actor === actor),
      )
    );
  });

export const revoke_all = (session: Session, now: number) =>
  Effect.gen(function* () {
    let next = session;
    for (const local of revocable(session, now)) {
      next = yield* edit(next, local.packet.access.vault, Change.RevokeAgents(), now);
    }
    return next;
  });

export const remove_vault = (session: Session, remote: Api, id: string) =>
  Effect.gen(function* () {
    const local = find_vault(session, id);
    if (!local || owner_of(local.packet.access) !== session.user.profile.id)
      return yield* denied("Only the owner can delete this vault.");
    if (local.base) {
      const connection = session.preferences.connection;
      if (!connection) return yield* denied("Connect before deleting a synced vault.");
      const target = { id, stamp: local.base.stamp, revision: local.base.revision };
      const signature = yield* sign(
        session.user,
        "delete",
        deletion_message(session.user.profile.id, target),
      );
      const receipt = yield* remote.remove(connection, { ...target, signature });
      if (receipt.id !== id) return yield* integrity();
    }
    return { ...session, vaults: session.vaults.filter((vault) => vault !== local) };
  });

export const publish = (session: Session, remote: Api, id: string, vault: Vault, now: number) =>
  Effect.gen(function* () {
    const original = find_vault(session, id);
    if (!original) return yield* invalid("Select a vault.");
    const revised = yield* revise(session.user, original.packet, {
      ...vault,
      activity: [
        { at: now, actor: session.user.profile.id, action: "Updated project", subject: vault.name },
        ...vault.activity,
      ].slice(0, 500),
    });
    const updated = replace_vault(session, { ...revised, base: original.base });
    return yield* sync(updated, remote);
  });

export const sync = (session: Session, remote: Api, keep_conflicts = false) =>
  Effect.gen(function* () {
    const connection = session.preferences.connection;
    if (!connection) return yield* denied("Connect to Artisan Street to sync.");
    const status = yield* remote.status(connection);
    if (status.profile_id !== session.user.profile.id || status.device !== connection.device)
      return yield* integrity();
    const active = new Map(status.vaults.map((h) => [h.id, h]));
    const output: Local[] = [];
    const local_copy = (local: Local) =>
      Effect.gen(function* () {
        if (!keep_conflicts)
          return yield* Effect.fail(
            new Conflict({
              message:
                "You edited this vault on more than one device. Keep both copies to review your changes.",
            }),
          );
        const copy = yield* create_vault(
          session.user,
          local.vault.name.slice(0, 235) + " (local copy)",
          Date.now(),
          local.vault.entries,
        );
        output.push({ ...copy, base: null });
      });
    for (const local of session.vaults) {
      const { base, packet } = local;
      const current = active.get(packet.access.vault);
      if (base && !current) {
        if (owner_of(packet.access) === session.user.profile.id) {
          const { proof } = yield* remote.deletion(connection, packet.access.vault);
          if (
            !proof ||
            proof.id !== packet.access.vault ||
            proof.revision < base.revision ||
            (proof.revision === base.revision && proof.stamp !== base.stamp)
          )
            return yield* integrity(
              "The server couldn’t confirm deletion. Your local vault was kept.",
            );
          yield* verify(
            session.user.profile,
            "delete",
            deletion_message(session.user.profile.id, proof),
            proof.signature,
          );
        }
        if (changed(local)) yield* local_copy(local);
        continue;
      }
      if (current && current.owner_id !== owner_of(packet.access)) return yield* integrity();
      if (current?.stamp === digest(packet.signature)) {
        if (current.revision !== packet.revision) return yield* integrity();
        output.push({ ...local, base: current });
        active.delete(current.id);
        continue;
      }
      if (
        base &&
        current &&
        (current.revision < base.revision ||
          (current.revision === base.revision && current.stamp !== base.stamp))
      )
        return yield* integrity("An older or conflicting vault revision was rejected.");
      if (changed(local)) {
        if (current && current.stamp !== base?.stamp) {
          yield* local_copy(local);
          continue;
        }
        const receipt = yield* remote.write(connection, packet, base?.stamp ?? null);
        if (receipt.id !== packet.access.vault) return yield* integrity();
        output.push({ ...local, base: head(packet) });
        active.delete(receipt.id);
      }
    }
    for (const current of active.values()) {
      if (session.preferences.hidden.includes(current.id)) continue;
      const packet = yield* remote.read(connection, current.id);
      const saved = find_vault(session, current.id);
      const opened = yield* open_vault(
        session.user,
        packet,
        saved && !changed(saved) ? saved.packet : undefined,
      );
      if (current.id !== packet.access.vault || current.owner_id !== owner_of(packet.access))
        return yield* integrity();
      if (current.stamp !== digest(packet.signature) || current.revision !== packet.revision)
        return yield* Effect.fail(
          new Conflict({ message: "This vault changed during sync. Sync again." }),
        );
      output.push({ ...opened, base: current });
    }
    const next: Session = { ...session, status, vaults: output };
    return next;
  });
