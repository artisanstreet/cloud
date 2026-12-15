import * as Editor from "./editor/model.ts";
import { Effect, Redacted, Schedule, Schema } from "effect";
import { Box, Public, encoded, fingerprint, id, sign, token, type Identity } from "./crypto.ts";
import { Release } from "./grants.ts";
import { Packet } from "./envelope.ts";
import {
  Conflict,
  Denied,
  Disconnected,
  Invalid,
  Unavailable,
  decode,
  denied,
  integrity,
} from "./error.ts";
import { counter, uuid } from "./model.ts";
import { digest, enrollment, link_id, request_id } from "./protocol.ts";

export const Account = Schema.Struct({
  id: Schema.String,
  email: Schema.String,
  profile_id: Schema.NullOr(fingerprint),
});
export type Account = typeof Account.Type;
export const Client = Schema.Literals([
  "Android",
  "iPhone",
  "Chrome extension",
  "Artisan Passwords",
]);
export const Authorization = Schema.Struct({ id: fingerprint, label: Client });
export type Authorization = typeof Authorization.Type;
export const authorization_from = (url: URL) =>
  Schema.decodeUnknownOption(Authorization)({
    id: url.searchParams.get("connect"),
    label: url.searchParams.get("client"),
  });
export const authorization_path = (request: Authorization) =>
  "/passwords?" + new URLSearchParams({ connect: request.id, client: request.label });
export const link = (user: Identity, label: string) =>
  Effect.gen(function* () {
    const client = yield* decode(Client, label, "Open this device in Artisan Passwords.");
    const device = yield* id;
    const credential = yield* token;
    const verifier = yield* token;
    const proof = {
      profile_id: user.profile.id,
      device,
      label: client,
      credential_hash: digest(credential),
      verifier,
    };
    return {
      request: { id: link_id(proof), label: client },
      proof,
      credential: Redacted.make(credential),
      expires: Date.now() + 300000,
    };
  });
export type Link = Effect.Success<ReturnType<typeof link>>;

export const Head = Schema.Struct({
  id: uuid,
  owner_id: fingerprint,
  revision: counter,
  stamp: fingerprint,
});
export type Head = typeof Head.Type;
const Removal = Schema.Struct({
  id: uuid,
  stamp: fingerprint,
  revision: counter,
  signature: encoded(6170, 6170),
});
const Deletion = Schema.Struct({ proof: Schema.NullOr(Removal) });
export const Status = Schema.Struct({
  device: uuid,
  profile_id: fingerprint,
  usage: Schema.Array(
    Schema.Struct({ id: fingerprint, last_used_at: Schema.NullOr(Schema.String), uses: counter }),
  ),
  devices: Schema.Array(
    Schema.Struct({
      id: uuid,
      label: Schema.String,
      created_at: Schema.String,
      last_seen_at: Schema.String,
    }),
  ),
  vaults: Schema.Array(Head),
});
export type Status = typeof Status.Type;
const State = Schema.Literals(["pending", "declined", "approved", "expired", "consumed"]);
export const Progress = Schema.Struct({ id: fingerprint, state: State, expires_at: Schema.String });
export type Progress = typeof Progress.Type;
export const Challenge = Schema.Struct({
  id: fingerprint,
  device_id: uuid,
  action: Schema.Literals(["enable", "disable", "email", "google", "github"]),
  email: Schema.String,
  requester: Schema.String,
  country: Schema.NullOr(Schema.String),
  expires_at: Schema.String,
  factor_id: Schema.NullOr(fingerprint),
  recovery_hash: Schema.NullOr(fingerprint),
});
export type Challenge = typeof Challenge.Type;
export const Phone = Schema.Struct({
  device: Schema.NullOr(uuid),
  challenge: Schema.NullOr(Challenge),
});
export type Phone = typeof Phone.Type;
export const PhoneAction = Schema.Union([
  Schema.Struct({ action: Schema.Literal("enable"), device: uuid, recovery_hash: fingerprint }),
  Schema.Struct({ action: Schema.Literal("disable"), device: uuid }),
]);
export type PhoneAction = typeof PhoneAction.Type;
export const Connection = Schema.Struct({
  credential: fingerprint,
  device: uuid,
  email: Schema.optional(Schema.String),
});
export type Connection = typeof Connection.Type;
export const Exchange = Schema.Struct({
  id: fingerprint,
  recipient: encoded(2091, 2091),
  credential_hash: fingerprint,
  intent: Schema.String.check(Schema.isBetweenLength(1, 1500000)),
});
export type Exchange = typeof Exchange.Type;
const Reply = Schema.Struct({ response: Schema.NullOr(Box), revoked: Schema.Boolean });
const Receipt = Schema.Struct({ id: uuid });
const Published = Schema.Struct({ id: uuid, stamp: fingerprint });
const Transferred = Schema.Struct({ source: Published, target: Published });
type Revision = { readonly packet: Packet; readonly previous: string };
const Reference = Schema.Struct({ id: fingerprint });

const failure = (status: number) => {
  switch (status) {
    case 401:
      return new Denied({ message: "Sign in or link this device again." });
    case 403:
      return new Denied({ message: "You don’t have permission for this change." });
    case 404:
      return new Invalid({
        message: "Passwords couldn’t find that vault, device or sharing code.",
      });
    case 409:
      return new Conflict({
        message: "Another device changed the vault. Sync to review the changes.",
      });
    case 410:
      return new Invalid({ message: "That request expired or has already been answered." });
    case 413:
      return new Invalid({ message: "That vault is too large to sync." });
    case 429:
      return new Unavailable({ message: "Too many requests. Try again in a minute." });
    default:
      return new Unavailable({
        message: "Passwords couldn’t reach Artisan Street. Check your connection and try again.",
      });
  }
};

const repeatable = new Set([
  "poll",
  "editor",
  "account",
  "status",
  "phone",
  "phone-progress",
  "profile",
  "read",
  "deletion",
  "waiting",
  "request",
]);
const retryable = new Set([502, 503, 504]);

export type Transport = (url: string, init: RequestInit) => Promise<Response>;
export const api = (origin: string, transport: Transport, selected_account?: string) => {
  const send = <S extends Schema.ConstraintDecoder<unknown>>(
    path: string,
    schema: S,
    auth: Connection | "session" | null,
    body?: unknown,
  ) =>
    Effect.gen(function* () {
      const headers = new Headers({ accept: "application/json" });
      if (auth === "session" && selected_account) headers.set("X-AST-Account", selected_account);
      if (auth && auth !== "session") headers.set("Authorization", "Passwords " + auth.credential);
      if (body !== undefined) headers.set("Content-Type", "application/json");
      const started = Date.now();
      const send_request = Effect.tryPromise({
        try: (signal) =>
          transport(origin + "/v1/passwords/" + path, {
            method: body === undefined ? "GET" : "POST",
            headers,
            credentials: auth === "session" ? "include" : "omit",
            redirect: "error",
            cache: "no-store",
            referrerPolicy: "no-referrer",
            signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          }),
        catch: () => failure(0),
      });
      const response = yield* repeatable.has(path) && globalThis.navigator?.onLine !== false
        ? send_request.pipe(
            Effect.flatMap((result) =>
              retryable.has(result.status)
                ? Effect.fail(failure(result.status))
                : Effect.succeed(result),
            ),
            Effect.retry({
              times: 2,
              schedule: Schedule.exponential(300),
              while: () => Date.now() - started < 15000,
            }),
          )
        : send_request;
      if (path === "status" && response.status === 401)
        return yield* Effect.fail(
          new Disconnected({
            message:
              "Sync access ended on this device. Your local vaults are still here. Reconnect in Settings.",
          }),
        );
      if (!response.ok) return yield* Effect.fail(failure(response.status));
      const value = yield* Effect.tryPromise({
        try: () => response.json(),
        catch: () => failure(0),
      });
      return yield* decode(schema, value, "Passwords received an unreadable response.");
    });

  const register = (user: Identity, account: Account, label: string, pending?: Link) =>
    Effect.gen(function* () {
      if (account.profile_id && account.profile_id !== user.profile.id)
        return yield* denied(
          "This account has a different vault. Use the recovery key or link an existing device.",
        );
      const device = pending?.proof.device ?? (yield* id);
      const credential = pending ? Redacted.value(pending.credential) : yield* token;
      const credential_hash = digest(credential);
      if (
        pending &&
        (pending.proof.profile_id !== user.profile.id ||
          pending.proof.credential_hash !== credential_hash ||
          pending.expires <= Date.now())
      )
        return yield* denied("Start a new sign-in on this device.");
      const signature = yield* sign(
        user,
        "enroll",
        enrollment(account.id, device, label, credential_hash),
      );
      const body = { device, credential_hash, label, signature, profile: user.profile };
      const reply = pending
        ? yield* send("connect", Receipt, null, { ...body, verifier: pending.proof.verifier })
        : yield* send("enroll", Receipt, "session", body);
      if (reply.id !== device) return yield* integrity();
      return { device, credential, email: account.email };
    });

  return {
    phone: (connection: Connection) => send("phone", Phone, connection),
    phone_setup: (action: PhoneAction) => send("phone-setup", Progress, "session", action),
    phone_progress: (id: string) => send("phone-progress", Progress, "session", { id }),
    phone_answer: (
      connection: Connection,
      id: string,
      signature: string | null,
      key: Public | null,
    ) => send("phone-answer", Reference, connection, { id, signature, key }),
    account: send("account", Account, "session"),
    enroll: (user: Identity, account: Account, label: string) => register(user, account, label),
    authorize: (request: Authorization) => send("authorize", Reference, "session", request),
    approved: (pending: Link) =>
      send("approved", Schema.Struct({ account: Schema.NullOr(Account) }), null, pending.proof),
    connect: (user: Identity, account: Account, pending: Link) =>
      register(user, account, pending.request.label, pending),
    editor: (connection: Connection, stamp: string | null = null) =>
      send("editor", Editor.Result, connection, { stamp }),
    editor_write: (connection: Connection, packet: Editor.Packet) =>
      send("editor-write", Receipt, connection, packet),
    editor_access: (connection: Connection, access: Editor.Access | Editor.Withdrawal) =>
      send("editor-access", Receipt, connection, access),
    status: (connection: Connection) => send("status", Status, connection),
    revoke: (connection: Connection, id: string) => send("revoke", Receipt, connection, { id }),
    profile: (connection: Connection, id: string) => send("profile", Public, connection, { id }),
    release: (credential: string) => send("release", Release, null, { credential }),
    read: (connection: Connection, id: string) => send("read", Packet, connection, { id }),
    transfer: (connection: Connection, source: Revision, target: Revision) =>
      send("transfer", Transferred, connection, { source, target }),
    write: (connection: Connection, packet: Packet, previous: string | null) =>
      send("write", Receipt, connection, { packet, previous }),
    remove: (connection: Connection, proof: typeof Removal.Type) =>
      send("remove", Receipt, connection, proof),
    deletion: (connection: Connection, id: string) =>
      send("deletion", Deletion, connection, { id }),
    waiting: (connection: Connection, recipient: string) =>
      send("waiting", Schema.Array(Reference), connection, { recipient }),
    start: (exchange: Exchange) => send("exchange", Reference, null, exchange),
    details: (connection: Connection, id: string) =>
      Effect.gen(function* () {
        const exchange = yield* send("request", Exchange, connection, { id });
        if (
          exchange.id !== id ||
          id !== request_id(exchange.recipient, exchange.credential_hash, exchange.intent)
        )
          return yield* integrity();
        return exchange;
      }),
    decide: (
      connection: Connection,
      id: string,
      response: Box | null,
      device: { id: string; label: string } | null = null,
    ) => send("decide", Reference, connection, { id, response, device }),
    poll: (id: string, credential: string) => send("poll", Reply, null, { id, credential }),
  };
};
export type Api = ReturnType<typeof api>;
