import { Effect, Redacted, Schema } from "effect";
import {
  decrypt, encrypt, identity_id, key, sign, unwrap, verify, wrap, type Identity,
} from "../crypto.ts";
import { Conflict, decode, denied, integrity, invalid } from "../error.ts";
import { Credential, engine_of, type Packet, type Vault, type Device, type Snapshot } from "./model.ts";
import { binding, message, permission, withdrawal, recipients, addressed, type Engine } from "./protocol.ts";
import type { Api, Connection } from "../api.ts";

export const entry = (vault: Vault, engine: Engine) =>
  vault.entries.find((packet) => packet.engine === engine);

export const available = (user: Identity, packet: Packet) =>
  packet.keys.some((key) => key.id === user.profile.id);

const check_packet = (vault: Vault, packet: Packet) =>
  Effect.gen(function* () {
    if (
      packet.vault !== vault.id ||
      (packet.action === "remove") !== (packet.ciphertext === null) ||
      (packet.ciphertext === null) !== (packet.keys.length === 0) ||
      packet.keys.some(({ id }, i) => i > 0 && packet.keys[i - 1]!.id >= id)
    ) return yield* integrity();
    yield* verify(packet.author, "editor-revision", message(packet), packet.signature);
  });

const progress = (vault: Vault, previous: Vault) =>
  previous.id === vault.id && previous.entries.every((prior) => {
    const current = entry(vault, prior.engine);
    return current && (current.revision > prior.revision ||
      (current.revision === prior.revision && current.signature === prior.signature));
  });

export const check_vault = (user: Identity, vault: Vault, previous: Vault | null = null) =>
  Effect.gen(function* () {
    const profiles = recipients(vault);
    if (
      (previous && !progress(vault, previous)) ||
      !profiles.some((profile) => profile.id === user.profile.id) ||
      profiles.some((profile, i) => identity_id(profile) !== profile.id || profile.id === profiles[i - 1]?.id) ||
      new Set(vault.entries.map((packet) => packet.engine)).size !== vault.entries.length
    ) return yield* integrity();
    yield* Effect.forEach(vault.entries, (packet) => check_packet(vault, packet), { discard: true });
    return profiles;
  });

const read_credential = (user: Identity, packet: Packet) =>
  Effect.gen(function* () {
    const recipient = packet.keys.find((key) => key.id === user.profile.id);
    if (!packet.ciphertext || !recipient) return yield* denied("Waiting for a computer with this key.");
    const purpose = binding(packet);
    const data_key = yield* unwrap(
      user.profile.kem, Redacted.value(user.decryption), purpose + "/" + recipient.id, recipient.box,
    );
    const bytes = yield* decrypt(data_key, purpose, packet.ciphertext).pipe(
      Effect.ensuring(Effect.sync(() => data_key.fill(0))),
    );
    const credential = yield* decode(
      Schema.fromJsonString(Credential), new TextDecoder().decode(bytes), "Invalid Editor credential.",
    ).pipe(Effect.ensuring(Effect.sync(() => bytes.fill(0))));
    if (engine_of(credential) !== packet.engine) return yield* integrity();
    return Redacted.make(credential);
  });

export const reveal = (user: Identity, vault: Vault, engine: Engine) =>
  Effect.gen(function* () {
    const packet = entry(vault, engine);
    if (!packet) return yield* invalid("This credential no longer exists.");
    yield* check_packet(vault, packet);
    return yield* read_credential(user, packet);
  });

const seal = (vault: Vault, engine: Engine, revision: number, value: Credential) =>
  Effect.gen(function* () {
    const profiles = recipients(vault);
    if (profiles.length > 256) return yield* invalid("Remove an unused computer first.");
    const purpose = binding({ vault: vault.id, engine, revision });
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    if (bytes.length > 36836) return yield* invalid("This credential is too long.");
    return yield* Effect.acquireUseRelease(
      key,
      (secret) => Effect.gen(function* () {
        const ciphertext = yield* encrypt(secret, purpose, bytes);
        const keys = yield* Effect.forEach(profiles, ({ id, kem }) =>
          Effect.map(wrap(kem, purpose + "/" + id, secret), (box) => ({ id, box })),
        );
        return { keys, ciphertext };
      }),
      (secret) => Effect.sync(() => {
        secret.fill(0);
        bytes.fill(0);
      }),
    );
  });

const revision = (user: Identity, vault: Vault, engine: Engine, action: Packet["action"], value: Credential | null) =>
  Effect.gen(function* () {
    const revision = (entry(vault, engine)?.revision ?? 0) + 1;
    const sealed = value ? yield* seal(vault, engine, revision, value) : { keys: [], ciphertext: null };
    const packet = {
      version: 1 as const, vault: vault.id, engine, revision, action, author: user.profile, ...sealed,
    };
    const signature = yield* sign(user, "editor-revision", message(packet));
    return { ...packet, signature };
  });

export const save = (user: Identity, vault: Vault, input: Credential) =>
  Effect.gen(function* () {
    yield* check_vault(user, vault);
    const value = yield* decode(Credential, input, "Enter a valid key without spaces.");
    return yield* revision(user, vault, engine_of(value), "save", value);
  });

export const remove = (user: Identity, vault: Vault, engine: Engine) =>
  Effect.gen(function* () {
    yield* check_vault(user, vault);
    if (!entry(vault, engine)?.ciphertext) return yield* invalid("This credential no longer exists.");
    return yield* revision(user, vault, engine, "remove", null);
  });

export const change_access = (user: Identity, vault: Vault, device: Device) =>
  Effect.gen(function* () {
    if (user.profile.id !== vault.owner?.id) return yield* denied("Unlock the owner’s vault.");
    const request = { vault: vault.id, id: device.profile.id, revision: device.revision, enabled: !device.enabled };
    const signature = yield* sign(user, "editor-access", permission(request));
    return { ...request, signature };
  });

export const revoke_recovery = (user: Identity, vault: Vault) =>
  Effect.gen(function* () {
    if (user.profile.id !== vault.owner?.id) return yield* denied("Unlock the owner’s vault.");
    if (!vault.recovery) return yield* invalid("This recovery key has already been revoked.");
    if (vault.entries.some((packet) => packet.ciphertext && !available(user, packet)))
      return yield* denied("Open Editor on a computer with access before revoking this key.");
    const id = vault.recovery.id;
    const signature = yield* sign(user, "editor-withdraw", withdrawal(vault.id, id));
    return { vault: vault.id, id, signature };
  });

export const grants = (user: Identity, vault: Vault, previous: Vault | null = null) =>
  Effect.gen(function* () {
    const profiles = yield* check_vault(user, vault, previous);
    const pending = vault.entries.filter((packet) =>
      available(user, packet) && !addressed(packet, profiles),
    );
    return yield* Effect.forEach(pending, (packet) => Effect.gen(function* () {
      const value = yield* read_credential(user, packet);
      return yield* revision(user, vault, packet.engine, "grant", Redacted.value(value));
    }));
  });

export const synchronize = (user: Identity, api: Api, connection: Connection, previous: Snapshot | null = null) =>
  Effect.gen(function* () {
    const current = yield* api.editor(connection, previous?.stamp);
    if ("unchanged" in current) {
      if (!previous || previous.owner?.id !== user.profile.id) return yield* integrity();
      return previous;
    }
    const { vault, stamp } = current;
    if (vault.owner?.id !== user.profile.id) return yield* integrity();
    const changes = yield* grants(user, vault, previous);
    if (!changes.length) return { ...vault, stamp };
    for (const packet of changes) {
      yield* api.editor_write(connection, packet);
    }
    const result = yield* api.editor(connection);
    if ("unchanged" in result || result.vault.id !== vault.id || result.vault.owner?.id !== user.profile.id)
      return yield* integrity();
    const updated = result.vault;
    const profiles = yield* check_vault(user, updated, vault);
    if (updated.entries.some((packet) => available(user, packet) && !addressed(packet, profiles)))
      return yield* Effect.fail(new Conflict({ message: "The allowed computers changed during sync." }));
    return { ...updated, stamp: result.stamp };
  });
