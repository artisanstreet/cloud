import { Effect, Redacted, Schema } from "effect";
import { utf8ToBytes as utf8 } from "@noble/hashes/utils.js";
import { type Api, type Connection, type Exchange } from "./api.ts";
import {
  Box,
  encoded,
  fingerprint,
  type Identity,
  id,
  new_exchange,
  recover,
  recovery_code,
  token,
  unwrap,
  wrap,
} from "./crypto.ts";
import { digest, request_id } from "./protocol.ts";
import { decode, denied, integrity, invalid } from "./error.ts";
import { uuid } from "./model.ts";

const label = Schema.String.check(
  Schema.isBetweenLength(1, 120),
  Schema.isPattern(/^[^\x00-\x1F\x7F]+$/),
);
export const Intent = Schema.TaggedUnion({
  Device: { id: uuid, label },
  Unlock: { id: uuid, recipient: encoded(2091, 2091), proof: fingerprint, issued: Schema.Int },
  Handoff: { application: fingerprint },
  Delivery: { handoff: fingerprint, body: encoded(38, 256) },
  Code: {
    id: uuid,
    recipient: encoded(2091, 2091),
    issued: Schema.Int,
    details: Box,
    signature: encoded(6170, 6170),
  },
  Website: {
    agent: label,
    thread: label,
    site: Schema.String.check(Schema.isBetweenLength(1, 1024)),
    action: Schema.Literals(["login", "factor"]),
    proof: Schema.NullOr(Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_-]{43}$/))),
  },
  Environment: {
    project: label,
    environment: label,
    agent: label,
    thread: label,
    variables: Schema.Array(label).check(Schema.isMaxLength(128)),
    setup: Schema.optionalKey(Schema.Boolean),
    scripts: Schema.optionalKey(
      Schema.Array(
        Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/)),
      ).check(Schema.isBetweenLength(1, 8)),
    ),
    duration: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 525600 })),
    binding: Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_-]{43}$/)),
    upload: Schema.NullOr(Schema.String.check(Schema.isBetweenLength(1, 1400000))),
  },
});
export type Intent = typeof Intent.Type;
export const { Device, Unlock, Environment, Website, Code, Handoff, Delivery } = Intent.cases;
export type Request = {
  readonly exchange: Exchange;
  readonly intent: Intent;
  readonly binding?: string;
};
export type Pending = Request & {
  readonly secret: Redacted.Redacted<Uint8Array>;
  readonly credential: Redacted.Redacted<string>;
};

type Channel = {
  recipient: string;
  secret: Redacted.Redacted<Uint8Array>;
  credential: Redacted.Redacted<string>;
};
export const begin = (remote: Api, intent: Intent, channel?: Channel) =>
  Effect.gen(function* () {
    const { secret, recipient } = channel ?? (yield* new_exchange);
    const credential = channel ? Redacted.value(channel.credential) : yield* token;
    const credential_hash = digest(credential);
    const valid = yield* decode(Intent, intent, "Check the request details.");
    const encoded = JSON.stringify(valid);
    const reference = request_id(recipient, credential_hash, encoded);
    const exchange = { id: reference, recipient, credential_hash, intent: encoded };
    const started = yield* remote.start(exchange);
    if (started.id !== reference) return yield* integrity();
    return { exchange, intent, secret, credential: Redacted.make(credential) };
  });

export const pair = (remote: Api, label: string) =>
  Effect.gen(function* () {
    const device = yield* id;
    return yield* begin(remote, Device.make({ id: device, label }));
  });

export const reference_from = (text: string) => {
  const reference = (URL.parse(text)?.hash ?? text.trim()).replace(/^#request=/, "");
  return /^[A-Za-z0-9_-]{43}(?:\.[A-Za-z0-9_-]{43})?$/.test(reference) ? reference : null;
};

export const lookup = (remote: Api, connection: Connection, reference: string) =>
  Effect.gen(function* () {
    const [id, binding] = (reference_from(reference) ?? "").split(".");
    if (!id) return yield* invalid("Paste the request link from the other device.");
    const exchange = yield* remote.details(connection, id);
    const intent = yield* decode(
      Schema.fromJsonString(Intent),
      exchange.intent,
      "This request isn’t supported by your version of Passwords.",
    );
    if (intent._tag === "Environment" && (!binding || digest(binding) !== intent.binding))
      return yield* denied("Paste the entire project approval link.");
    return { exchange, intent, ...(binding ? { binding } : {}) };
  });

export const approve_device = (
  remote: Api,
  connection: Connection,
  user: Identity,
  request: Request,
) =>
  Effect.gen(function* () {
    const { exchange, intent } = request;
    if (intent._tag !== "Device") return yield* denied("This isn’t a device request.");
    const box = yield* wrap(exchange.recipient, exchange.id, utf8(recovery_code(user)));
    return yield* remote.decide(connection, exchange.id, box, {
      id: intent.id,
      label: intent.label,
    });
  });

export const receive = (remote: Api, pending: Pending) =>
  Effect.gen(function* () {
    const reply = yield* remote.poll(pending.exchange.id, Redacted.value(pending.credential));
    if (reply.revoked) return yield* denied("The request was declined.");
    return reply.response;
  });

export const decrypt_reply = (pending: Pending, response: Box) =>
  Effect.gen(function* () {
    const bytes = yield* unwrap(
      pending.intent._tag === "Unlock" || pending.intent._tag === "Code"
        ? pending.intent.recipient
        : pending.exchange.recipient,
      Redacted.value(pending.secret),
      pending.exchange.id,
      response,
    );
    const text = new TextDecoder().decode(bytes);
    bytes.fill(0);
    return text;
  });

export const finish_pair = (remote: Api, pending: Pending, response: Box) =>
  Effect.gen(function* () {
    if (pending.intent._tag !== "Device") return yield* integrity();
    const code = yield* decrypt_reply(pending, response);
    const user = yield* recover(code);
    const connection = {
      device: pending.intent.id,
      credential: Redacted.value(pending.credential),
    };
    const status = yield* remote.status(connection);
    if (status.profile_id !== user.profile.id || status.device !== pending.intent.id)
      return yield* integrity();
    return { user, connection };
  });
