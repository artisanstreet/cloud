import { Data, Effect, Schema } from "effect";
import { digest, valid_signature } from "@artisanstreet/passwords/protocol";
import { addressed, message, permission, withdrawal, recipients, recovery, registration } from "@artisanstreet/passwords/editor/protocol";
import { DbTag, TxTag, db_run } from "../../services/deps.ts";
import { conflict, forbidden, internal, unauthorized } from "../../errors.ts";
import * as C from "../../contracts/editor/vault.ts";
import type { MachinePrincipal } from "../../services/machines.ts";
import account from "../../db/queries/editor/vault/account.sql";
import machine from "../../db/queries/editor/vault/machine.sql";
import check from "../../db/queries/editor/vault/check.sql";
import register from "../../db/queries/editor/vault/register.sql";
import devices from "../../db/queries/editor/vault/devices.sql";
import recovery_key from "../../db/queries/editor/vault/recovery.sql";
import put_recovery from "../../db/queries/editor/vault/recoverable.sql";
import forget_recovery from "../../db/queries/editor/vault/forget.sql";
import owner from "../../db/queries/editor/vault/owner.sql";
import entries from "../../db/queries/editor/vault/entries.sql";
import current from "../../db/queries/editor/vault/current.sql";
import save from "../../db/queries/editor/vault/save.sql";
import history from "../../db/queries/editor/vault/history.sql";
import record from "../../db/queries/editor/vault/record.sql";
import prune from "../../db/queries/editor/vault/prune.sql";
import access from "../../db/queries/editor/vault/access.sql";
import lock_device from "../../db/queries/passwords/lock-device.sql";

type Passwords = { readonly account_id: string; readonly id: string; readonly profile_id: string };
type Actor = Data.TaggedEnum<{ Machine: MachinePrincipal; Passwords: Passwords }>;
export const Actor = Data.taggedEnum<Actor>();
type Roster = Pick<typeof C.Vault.Type, "id" | "owner" | "recovery" | "devices">;
type Packet = typeof C.Packet.Type;

const verify = (check: () => boolean) =>
  Effect.try({ try: check, catch: () => forbidden("invalid vault proof") }).pipe(
    Effect.filterOrFail(Boolean, () => forbidden("invalid vault proof")),
  );

const lock = (actor: Actor) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const result = yield* db_run(() => account.run(db, { account: actor.account_id }));
    if (!result) return yield* Effect.fail(unauthorized());
    const active = yield* Actor.$match(actor, {
      Machine: ({ machine_id, account_id }) =>
        db_run(() => machine.run(db, { machine_id, account: account_id })),
      Passwords: ({ id, profile_id }) => db_run(() => lock_device.run(db, { id, profile_id })),
    });
    if (!active) return yield* Effect.fail(unauthorized());
    return result.id;
  });

const roster = (account: string, id: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const profile = yield* db_run(() => owner.run(db, { account }));
    const backup = yield* db_run(() => recovery_key.run(db, { vault_id: id }));
    const rows = yield* db_run(() => devices.run(db, { account }));
    return {
      id,
      owner: profile ?? null,
      recovery: backup ?? null,
      devices: rows.map(({ machine_id, label, enabled, revision, id, kem, signer }) => ({
        machine_id, label, enabled, revision, profile: { id, kem, signer },
      })),
    } satisfies Roster;
  });

const parse_packet = (raw: string) =>
  Schema.decodeUnknown(Schema.parseJson(C.Packet))(raw).pipe(
    Effect.mapError(() => internal("Editor credential unavailable")),
  );

const snapshot = (vault: Roster) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const query = { vault_id: vault.id };
    const rows = yield* db_run(() => entries.run(db, query));
    const events = yield* db_run(() => history.run(db, query));
    return {
      ...vault,
      entries: yield* Effect.forEach(rows, (row) => parse_packet(row.packet)),
      history: yield* Effect.forEach(events, (event) =>
        Schema.decodeUnknown(C.Vault.fields.history.value)({
          ...event, created_at: new Date(event.created_at).toISOString(),
        }).pipe(Effect.mapError(() => internal("Editor vault history unavailable"))),
      ),
    };
  });

const stamp = (id: string, owner: string | null, backup: string | null, devices: string | null, entries: string | null) =>
  digest(JSON.stringify([id, owner, backup, devices ?? "", entries ?? ""]));

const version = (vault: typeof C.Vault.Type) =>
  stamp(
    vault.id,
    vault.owner?.id ?? null,
    vault.recovery?.id ?? null,
    vault.devices.map(({ profile, revision, label }) =>
      [profile.id, revision, new TextEncoder().encode(label).length, label].join(":"),
    ).join(","),
    vault.entries.map((entry) => entry.engine + ":" + entry.revision).join(","),
  );

const latest = (actor: Actor, id: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const current = yield* db_run(() => check.run(db, {
      account: actor.account_id,
      subject: Actor.$match(actor, { Machine: (m) => m.machine_id, Passwords: (p) => p.id }),
      passwords: Actor.$is("Passwords")(actor),
      id,
    }));
    if (!current) return yield* Effect.fail(unauthorized());
    return {
      enabled: Actor.$is("Passwords")(actor) || current.enabled,
      stamp: stamp(current.vault_id, current.owner_id, current.recovery_id, current.devices, current.entries),
    };
  });

export const sync = (principal: MachinePrincipal, input: typeof C.Request.Type) =>
  Effect.gen(function* () {
    const { account_id, machine_id } = principal;
    const profile_id = "profile" in input ? input.profile.id : input.id;
    if ("stamp" in input) {
      const current = yield* latest(Actor.Machine(principal), profile_id);
      if (!current.enabled) return { vault: null };
      if (input.stamp === current.stamp) return { unchanged: true } as const;
    } else {
      yield* verify(() =>
        valid_signature(input.profile, "editor-device", registration(account_id, machine_id, profile_id), input.signature),
      );
    }
    const tx = yield* TxTag;
    return yield* tx.transaction(
      Effect.gen(function* () {
        const { db } = yield* DbTag;
        const id = yield* lock(Actor.Machine(principal));
        if ("profile" in input) yield* db_run(() => register.run(db, { machine_id, ...input.profile }));
        const vault = yield* roster(account_id, id);
        const me = vault.devices.find((d) => d.machine_id === machine_id);
        if (!me || me.profile.id !== profile_id || vault.owner?.id === profile_id || vault.recovery?.id === profile_id)
          return yield* Effect.fail(forbidden("computer identity mismatch"));
        if (!me.enabled) return { vault: null };
        const current = yield* snapshot(vault);
        return { vault: current, stamp: version(current) };
      }),
    );
  });

const require_grants = (vault_id: string, recipient: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const rows = yield* db_run(() => entries.run(db, { vault_id }));
    for (const row of rows) {
      const packet = yield* parse_packet(row.packet);
      if (packet.ciphertext && !packet.keys.some((key) => key.id === recipient))
        return yield* Effect.fail(forbidden("waiting for vault access"));
    }
  });

export const set_recovery = (principal: MachinePrincipal, input: typeof C.Recovery.Type) =>
  Effect.gen(function* () {
    const { previous, next } = input;
    if (next) yield* verify(() => valid_signature(
      next.profile, "editor-recovery", recovery(input.vault, previous, next.profile.id), next.signature,
    ));
    const tx = yield* TxTag;
    return yield* tx.transaction(
      Effect.gen(function* () {
        const { db } = yield* DbTag;
        const id = yield* lock(Actor.Machine(principal));
        if (id !== input.vault) return yield* Effect.fail(forbidden());
        const vault = yield* roster(principal.account_id, id);
        const me = vault.devices.find((d) => d.machine_id === principal.machine_id && d.enabled);
        if (!me) return yield* Effect.fail(forbidden());
        if ((vault.recovery?.id ?? null) !== previous || previous === (next?.profile.id ?? null))
          return yield* Effect.fail(conflict("recovery key changed"));
        if (next && (vault.owner?.id === next.profile.id || vault.devices.some((d) => d.profile.id === next.profile.id)))
          return yield* Effect.fail(forbidden("use a separate recovery key"));
        yield* require_grants(id, me.profile.id);
        const changed = next
          ? yield* db_run(() => put_recovery.run(db, { vault_id: id, ...next.profile }))
          : yield* db_run(() => forget_recovery.run(db, { vault_id: id }));
        if (!changed?.id) return yield* Effect.fail(conflict("recovery key changed"));
        return { id };
      }),
    );
  });

export const open = (device: Passwords, input: typeof C.OwnerRequest.Type) =>
  Effect.gen(function* () {
    const actor = Actor.Passwords(device);
    if (input.stamp !== null && input.stamp === (yield* latest(actor, device.profile_id)).stamp)
      return { unchanged: true } as const;
    const tx = yield* TxTag;
    return yield* tx.transaction(
      Effect.gen(function* () {
        const id = yield* lock(actor);
        const vault = yield* snapshot(yield* roster(device.account_id, id));
        return { vault, stamp: version(vault) };
      }),
    );
  });

export const set_access = (device: Passwords, input: typeof C.Access.Type) =>
  Effect.gen(function* () {
    const tx = yield* TxTag;
    return yield* tx.transaction(
      Effect.gen(function* () {
        const { db } = yield* DbTag;
        const id = yield* lock(Actor.Passwords(device));
        const vault = yield* roster(device.account_id, id);
        const profile = vault.owner;
        if (!profile || input.vault !== id) return yield* Effect.fail(forbidden());
        if (!("revision" in input)) {
          yield* verify(() => valid_signature(profile, "editor-withdraw", withdrawal(id, input.id), input.signature));
          if (vault.recovery?.id !== input.id) return yield* Effect.fail(conflict("recovery key changed"));
          yield* require_grants(id, profile.id);
          const changed = yield* db_run(() => forget_recovery.run(db, { vault_id: id }));
          if (!changed?.id) return yield* Effect.fail(conflict("recovery key changed"));
          return { id };
        }
        yield* verify(() => valid_signature(profile, "editor-access", permission(input), input.signature));
        const changed = yield* db_run(() => access.run(db, {
          account: device.account_id, id: input.id, enabled: input.enabled, revision: input.revision,
        }));
        if (changed.length !== 1) return yield* Effect.fail(conflict("computer access changed"));
        return { id };
      }),
    );
  });

const authorize = (actor: Actor, vault: Roster, packet: Packet) =>
  Effect.gen(function* () {
    const writer = Actor.$match(actor, {
      Machine: ({ machine_id }) => vault.devices.find((d) => d.machine_id === machine_id && d.enabled)?.profile,
      Passwords: () => vault.owner,
    });
    if (!writer || writer.id !== packet.author.id || packet.vault !== vault.id)
      return yield* Effect.fail(forbidden());
    const removed = packet.action === "remove";
    if (removed !== (packet.ciphertext === null) || (removed && packet.keys.length !== 0))
      return yield* Effect.fail(forbidden("invalid credential revision"));
    if (!removed && !addressed(packet, recipients(vault)))
      return yield* Effect.fail(conflict("vault recipients changed"));
  });

export const write = (actor: Actor, packet: Packet) =>
  Effect.gen(function* () {
    yield* verify(() => valid_signature(packet.author, "editor-revision", message(packet), packet.signature));
    const tx = yield* TxTag;
    return yield* tx.transaction(
      Effect.gen(function* () {
        const { db } = yield* DbTag;
        const id = yield* lock(actor);
        yield* authorize(actor, yield* roster(actor.account_id, id), packet);
        const { engine, revision, action } = packet;
        const query = { vault_id: id, engine };
        const prior = yield* db_run(() => current.run(db, query));
        const stamp = digest(packet.signature);
        if (prior?.stamp === stamp) return { id };
        if (revision !== (prior?.revision ?? 0) + 1)
          return yield* Effect.fail(conflict("credential changed"));
        if (action !== "save") {
          const existing = prior && (yield* parse_packet(prior.packet));
          if (!existing?.ciphertext)
            return yield* Effect.fail(conflict("credential unavailable"));
          if (action === "grant" && !existing.keys.some((key) => key.id === packet.author.id))
            return yield* Effect.fail(forbidden());
        }
        const written = yield* db_run(() => save.run(db, {
          ...query, revision, stamp, packet: JSON.stringify(packet),
        }));
        if (!written?.vault_id) return yield* Effect.fail(conflict("credential changed"));
        yield* db_run(() => record.run(db, { ...query, revision, action, author: packet.author.id }));
        if (revision > 30) yield* db_run(() => prune.run(db, { ...query, cutoff: revision - 30 }));
        return { id };
      }),
    );
  });
