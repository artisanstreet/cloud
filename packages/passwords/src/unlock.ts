import { Effect, Redacted, Schema } from "effect";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { equalBytes } from "@noble/ciphers/utils.js";
import { utf8ToBytes as utf8 } from "@noble/hashes/utils.js";
import { base64urlnopad as base64 } from "@scure/base";
import { type Api, type Connection, type Status } from "./api.ts";
import {
  type Identity,
  type Box,
  fingerprint,
  encoded,
  device_proof,
  digest,
  new_exchange,
  token,
  recover,
  recovery_code,
  wrap,
} from "./crypto.ts";
import { begin, decrypt_reply, lookup, Unlock, type Pending, type Request } from "./exchange.ts";
import { denied, integrity } from "./error.ts";
import { inspect_code } from "./codes.ts";
import { uuid } from "./model.ts";

export const Local = Schema.Struct({
  device: uuid,
  owner: fingerprint,
  mailbox: encoded(2091, 2091),
  secret: fingerprint,
});
export type Local = typeof Local.Type;

export const remember = (user: Identity, device: string): Local => ({
  device,
  owner: user.profile.id,
  mailbox: user.profile.kem,
  secret: device_proof(user, device),
});

const proof = (local: Local, recipient: string, hash: string, issued: number) => {
  const body = JSON.stringify([
    "artisan-passwords-v1/unlock",
    local.owner,
    local.device,
    recipient,
    hash,
    issued,
  ]);
  return hmac(sha256, base64.decode(local.secret), utf8(body));
};

export const request_unlock = (remote: Api, local: Local, now: number) =>
  Effect.gen(function* () {
    const { recipient, secret } = yield* new_exchange;
    const credential = yield* token;
    const intent = Unlock.make({
      id: local.device,
      recipient,
      proof: base64.encode(proof(local, recipient, digest(credential), now)),
      issued: now,
    });
    return yield* begin(remote, intent, {
      recipient: local.mailbox,
      secret,
      credential: Redacted.make(credential),
    });
  });

export const verify_request = (user: Identity, status: Status, request: Request, now: number) =>
  Effect.gen(function* () {
    const { intent, exchange } = request;
    if (
      intent._tag !== "Unlock" ||
      exchange.recipient !== user.profile.kem ||
      user.profile.id !== status.profile_id
    )
      return yield* denied("This request belongs to another vault.");
    const device = status.devices.find((d) => d.id === intent.id);
    if (!device || device.id === status.device)
      return yield* denied("The requesting device isn’t linked.");
    if (intent.issued < now - 300000 || intent.issued > now + 60000)
      return yield* denied("Restart the unlock request on the other device.");
    const local = remember(user, device.id);
    const expected = proof(local, intent.recipient, exchange.credential_hash, intent.issued);
    if (!equalBytes(expected, base64.decode(intent.proof))) return yield* integrity();
    return device;
  });

export const inbox = (remote: Api, connection: Connection, user: Identity) =>
  Effect.gen(function* () {
    const refs = yield* remote.waiting(connection, user.profile.kem);
    if (!refs.length) return null;
    const status = yield* remote.status(connection);
    for (const { id } of refs) {
      const candidate = yield* Effect.gen(function* () {
        const request = yield* lookup(remote, connection, id);
        if (request.intent._tag === "Code")
          return { id, ...(yield* inspect_code(user, status, request, Date.now())) };
        const device = yield* verify_request(user, status, request, Date.now());
        return { id, device, code: null };
      }).pipe(Effect.orElseSucceed(() => null));
      if (candidate) return candidate;
    }
    return null;
  });

export const approve_unlock = (
  remote: Api,
  connection: Connection,
  user: Identity,
  status: Status,
  request: Request,
  now: number,
) =>
  Effect.gen(function* () {
    yield* verify_request(user, status, request, now);
    if (request.intent._tag !== "Unlock" || status.device !== connection.device)
      return yield* integrity();
    const plaintext = utf8(recovery_code(user));
    const box = yield* wrap(request.intent.recipient, request.exchange.id, plaintext).pipe(
      Effect.ensuring(Effect.sync(() => plaintext.fill(0))),
    );
    return yield* remote.decide(connection, request.exchange.id, box);
  });

export const finish_unlock = (local: Local, pending: Pending, box: Box) =>
  Effect.gen(function* () {
    if (pending.intent._tag !== "Unlock" || pending.intent.id !== local.device)
      return yield* integrity();
    const user = yield* recover(yield* decrypt_reply(pending, box));
    if (user.profile.id !== local.owner || device_proof(user, local.device) !== local.secret)
      return yield* integrity();
    return user;
  });
