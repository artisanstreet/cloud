import { Effect, Redacted, Schema } from "effect";
import { utf8ToBytes as utf8 } from "@noble/hashes/utils.js";
import { base64urlnopad as base64 } from "@scure/base";
import type { Api, Connection } from "./api.ts";
import {
  type Box,
  decrypt,
  digest,
  encoded,
  encrypt,
  fingerprint,
  new_exchange,
  token,
  wrap,
} from "./crypto.ts";
import { decode, denied, integrity } from "./error.ts";
import {
  begin,
  decrypt_reply,
  Delivery,
  Handoff,
  lookup,
  type Pending,
  type Request,
} from "./exchange.ts";
import type { Application } from "./provision.ts";

const Channel = Schema.Struct({ mailbox: encoded(2091, 2091), secret: fingerprint });
type Channel = typeof Channel.Type;
type Approval = {
  readonly application: string;
  readonly handoff: string;
  readonly channel: Redacted.Redacted<Channel>;
};
const context = ({ application, handoff, channel }: Approval) =>
  JSON.stringify([
    "artisan-passwords-v1/project-review",
    application,
    handoff,
    Redacted.value(channel).mailbox,
  ]);
export const match_code = (approval: Approval) => {
  const bytes = base64.decode(
    digest(JSON.stringify([context(approval), Redacted.value(approval.channel).secret])),
  );
  const code = String(
    new DataView(bytes.buffer, bytes.byteOffset).getUint32(0) % 100000000,
  ).padStart(8, "0");
  return code.slice(0, 4) + " " + code.slice(4);
};

export const introduce = (remote: Api, application: Application) =>
  begin(remote, Handoff.make({ application: application.exchange.id }));

export const connect = (remote: Api, connection: Connection, request: Request) =>
  Effect.gen(function* () {
    const { intent, exchange } = request;
    if (intent._tag !== "Handoff") return yield* integrity();
    const { recipient, secret } = yield* new_exchange;
    Redacted.value(secret).fill(0);
    const channel = { mailbox: recipient, secret: yield* token };
    const bytes = utf8(JSON.stringify(channel));
    const response = yield* wrap(exchange.recipient, exchange.id, bytes).pipe(
      Effect.ensuring(Effect.sync(() => bytes.fill(0))),
    );
    yield* remote.decide(connection, exchange.id, response);
    return {
      application: intent.application,
      handoff: exchange.id,
      channel: Redacted.make(channel),
    };
  });

export const challenge = (pending: Pending, reply: Box) =>
  Effect.gen(function* () {
    if (pending.intent._tag !== "Handoff") return yield* integrity();
    const channel = yield* decode(
      Schema.fromJsonString(Channel),
      yield* decrypt_reply(pending, reply),
      "Check the project approval in Passwords.",
    );
    return {
      application: pending.intent.application,
      handoff: pending.exchange.id,
      channel: Redacted.make(channel),
    };
  });

export const deliver = (
  remote: Api,
  approval: Approval,
  application: Application,
  approved: boolean,
) =>
  Effect.gen(function* () {
    if (
      application.exchange.id !== approval.application ||
      application.intent._tag !== "Environment" ||
      digest(application.binding) !== application.intent.binding
    )
      return yield* integrity();
    const { mailbox, secret } = Redacted.value(approval.channel);
    const plaintext = utf8(JSON.stringify(approved ? application.binding : null));
    const key = base64.decode(secret);
    const body = yield* encrypt(key, context(approval), plaintext).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          key.fill(0);
          plaintext.fill(0);
        }),
      ),
    );
    yield* begin(remote, Delivery.make({ handoff: approval.handoff, body }), {
      recipient: mailbox,
      secret: application.secret,
      credential: Redacted.make(yield* token),
    });
  });

export const receive_project = (remote: Api, connection: Connection, approval: Approval) =>
  Effect.gen(function* () {
    const { mailbox, secret } = Redacted.value(approval.channel);
    const waiting = yield* remote.waiting(connection, mailbox);
    for (const { id } of waiting) {
      const message = yield* lookup(remote, connection, id);
      const intent = message.intent;
      if (
        intent._tag !== "Delivery" ||
        intent.handoff !== approval.handoff ||
        message.exchange.recipient !== mailbox
      )
        continue;
      const key = base64.decode(secret);
      const bytes = yield* decrypt(key, context(approval), intent.body).pipe(
        Effect.ensuring(Effect.sync(() => key.fill(0))),
      );
      const text = new TextDecoder().decode(bytes);
      bytes.fill(0);
      const binding = yield* decode(
        Schema.fromJsonString(Schema.NullOr(fingerprint)),
        text,
        "The project confirmation is invalid.",
      );
      yield* remote.decide(connection, id, null);
      if (!binding) return yield* denied("The agent client canceled this request.");
      const project = yield* lookup(remote, connection, approval.application + "." + binding);
      if (project.intent._tag !== "Environment") return yield* integrity();
      return project;
    }
    return null;
  });
