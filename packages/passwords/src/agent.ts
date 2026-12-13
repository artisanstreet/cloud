import { Effect, Redacted, Schema } from "effect";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { equalBytes } from "@noble/ciphers/utils.js";
import { utf8ToBytes as utf8 } from "@noble/hashes/utils.js";
import { base64urlnopad as base64 } from "@scure/base";
import { encoded, fingerprint, new_exchange, token, wrap } from "./crypto.ts";
import { digest } from "./protocol.ts";
import { decode, denied, invalid, integrity } from "./error.ts";
import { type Api } from "./api.ts";
import { type Entry, type Access, permission, counter, uuid } from "./model.ts";
import { type Request, type Pending, Website, begin, receive, decrypt_reply } from "./exchange.ts";
import { origin } from "./items.ts";

const action = Schema.Literals(["login", "factor"]);
export type Use = typeof action.Type;
export const Ticket = Schema.Struct({
  recipient: encoded(2091, 2091),
  secret: fingerprint,
  site: Schema.String,
  agent: Schema.String,
  thread: Schema.String,
  action,
  tab: Schema.Int,
  vault: uuid,
  entry: uuid,
  expires: counter,
  seen: Schema.Array(fingerprint),
});
export type Ticket = typeof Ticket.Type;
const Receipt = Schema.Struct({
  request: fingerprint,
  site: Schema.String,
  action,
  expires: counter,
  continuation: Schema.NullOr(fingerprint),
});
export type Agent = {
  readonly recipient: string;
  readonly secret: Redacted.Redacted<Uint8Array>;
  readonly continuation: Redacted.Redacted<string> | null;
  readonly expires: number;
};
export type Action = Pick<Ticket, "agent" | "thread" | "site" | "action">;
const proof = (action: Action, recipient: string, hash: string, secret: string) => {
  const message = JSON.stringify([
    "agent/fill/v1",
    action.agent,
    action.thread,
    action.site,
    action.action,
    recipient,
    hash,
  ]);
  return base64.encode(hmac(sha256, base64.decode(secret), utf8(message)));
};

export const request_fill = (remote: Api, action: Action, existing?: Agent) =>
  Effect.gen(function* () {
    if (origin(action.site) !== action.site)
      return yield* invalid("Select a secure website origin.");
    const channel = existing?.continuation && existing.expires > Date.now() ? existing : null;
    const { recipient, secret } = channel ?? (yield* new_exchange);
    const credential = yield* token;
    const signature = channel?.continuation
      ? proof(action, recipient, digest(credential), Redacted.value(channel.continuation))
      : null;
    const intent = yield* Effect.try(() => Website.make({ ...action, proof: signature })).pipe(
      Effect.orElseSucceed(() => null),
    );
    if (!intent) return yield* invalid("Check the site and thread name.");
    return yield* begin(remote, intent, {
      recipient,
      secret,
      credential: Redacted.make(credential),
    });
  });

export const candidate = (intent: typeof Website.Type, access: Access, entry: Entry) => {
  const login = entry.fields.content;
  if (
    entry.trashed !== null ||
    login._tag !== "Login" ||
    !origin(intent.site) ||
    origin(login.website) !== intent.site ||
    !(intent.action === "login" ? login.password || login.username : login.otp)
  )
    return "Never";
  return permission(access.policy, entry, intent.action === "login" ? "credentials" : "factors");
};

export const authorize = (
  request: Request,
  scope: { tab: number; vault: string; entry: string },
  now: number,
) =>
  Effect.gen(function* () {
    const intent = request.intent;
    if (intent._tag !== "Website") return yield* denied("Choose a website request.");
    return Ticket.make({
      ...scope,
      recipient: request.exchange.recipient,
      secret: yield* token,
      site: intent.site,
      agent: intent.agent,
      thread: intent.thread,
      action: intent.action,
      expires: now + 900000,
      seen: [request.exchange.id],
    });
  });

export const permitted = (
  ticket: Ticket,
  request: Request,
  access: Access,
  entry: Entry,
  now: number,
) => {
  const { exchange, intent } = request;
  if (
    intent._tag !== "Website" ||
    !intent.proof ||
    ticket.seen.includes(exchange.id) ||
    ticket.seen.length >= 32 ||
    ticket.tab < 0 ||
    ticket.vault !== access.vault ||
    entry.id !== ticket.entry ||
    now >= ticket.expires ||
    ticket.recipient !== exchange.recipient ||
    intent.agent !== ticket.agent ||
    intent.thread !== ticket.thread ||
    intent.site !== ticket.site ||
    ticket.action !== intent.action ||
    candidate(intent, access, entry) !== "Always"
  )
    return false;
  const expected = proof(intent, exchange.recipient, exchange.credential_hash, ticket.secret);
  return equalBytes(utf8(expected), utf8(intent.proof));
};

export const complete = (request: Request, ticket: Ticket | null) =>
  Effect.gen(function* () {
    if (request.intent._tag !== "Website") return yield* integrity();
    const receipt = Receipt.make({
      request: request.exchange.id,
      site: request.intent.site,
      action: request.intent.action,
      expires: ticket?.expires ?? 0,
      continuation: ticket?.secret ?? null,
    });
    return yield* wrap(
      request.exchange.recipient,
      request.exchange.id,
      utf8(JSON.stringify(receipt)),
    );
  });

export const collect = (remote: Api, pending: Pending) =>
  Effect.gen(function* () {
    const reply = yield* receive(remote, pending);
    if (!reply) return null;
    const receipt = yield* decode(
      Schema.fromJsonString(Receipt),
      yield* decrypt_reply(pending, reply),
      "Unable to read the browser receipt.",
    );
    if (
      pending.intent._tag !== "Website" ||
      receipt.request !== pending.exchange.id ||
      receipt.site !== pending.intent.site ||
      receipt.action !== pending.intent.action
    )
      return yield* integrity();
    return {
      recipient: pending.exchange.recipient,
      secret: pending.secret,
      continuation: receipt.continuation ? Redacted.make(receipt.continuation) : null,
      expires: receipt.expires,
    };
  });
