import { Effect, Redacted, Schema } from "effect";
import { utf8ToBytes as utf8 } from "@noble/hashes/utils.js";
import type { Api, Status } from "./api.ts";
import {
  digest,
  encoded,
  fingerprint,
  new_exchange,
  sign,
  token,
  unwrap,
  verify,
  wrap,
  type Identity,
  type Box,
} from "./crypto.ts";
import { decode, denied, integrity } from "./error.ts";
import { begin, Code, decrypt_reply, type Pending, type Request } from "./exchange.ts";
import { counter, type Entry, type Authenticator, type Login, permission, uuid } from "./model.ts";
import { origin } from "./items.ts";
import { find_vault, trusted, type Session } from "./session.ts";

export const CodeValue = Schema.Struct({
  code: Schema.String.check(Schema.isPattern(/^[0-9]{6,8}$/)),
  expires: counter,
});
export type CodeValue = typeof CodeValue.Type;
const Signed = Schema.Struct({ value: CodeValue, signature: encoded(6170, 6170) });
const Target = Schema.Struct({
  vault: uuid,
  entry: uuid,
  handle: fingerprint,
  grant: Schema.NullOr(fingerprint),
});
export type Target = typeof Target.Type;
export type Key = { handle: string; digits: number; period: number };
export const key_for = (vault: string, entry: string, login: Login, auth: Authenticator): Key => ({
  handle: digest(
    JSON.stringify([
      "artisan-passwords-v1/phone-key",
      vault,
      entry,
      origin(login.website),
      login.username,
      auth.id,
      auth.owner,
      auth.digits,
      auth.period,
    ]),
  ),
  digits: auth.digits,
  period: auth.period,
});

export const target_for = (user: Identity, vault: string, entry: Entry, grant: string | null) =>
  Effect.gen(function* () {
    const login = entry.fields.content;
    if (
      entry.trashed !== null ||
      login._tag !== "Login" ||
      !login.authenticator ||
      login.otp ||
      login.authenticator.owner !== user.profile.id
    )
      return yield* denied("Open the vault that set up this verification code.");
    const key = key_for(vault, entry.id, login, login.authenticator);
    return { vault, entry: entry.id, handle: key.handle, grant };
  });

export const resolve_target = (session: Session, target: Target, device: string, now: number) =>
  Effect.gen(function* () {
    const vault = find_vault(session, target.vault);
    const entry = vault?.vault.entries.find((e) => e.id === target.entry);
    const login = entry?.fields.content;
    if (
      !vault ||
      !entry ||
      !trusted(session, vault) ||
      entry.trashed !== null ||
      login?._tag !== "Login" ||
      login.otp ||
      !login.authenticator ||
      login.authenticator.owner !== session.user.profile.id
    )
      return yield* denied("This login is no longer available.");
    const key = key_for(target.vault, entry.id, login, login.authenticator);
    if (target.handle !== key.handle)
      return yield* denied("The login has changed. Request a new code.");
    const grant = vault.vault.browsers?.find((g) => g.id === target.grant);
    const policy = vault.packet.access.policy;
    if (
      target.grant &&
      (!grant ||
        grant.actor !== session.user.profile.id ||
        grant.entry !== entry.id ||
        grant.site !== origin(login.website) ||
        grant.device !== device ||
        grant.expires <= now ||
        permission(policy, entry, "credentials") === "Never" ||
        permission(policy, entry, "factors") === "Never")
    )
      return yield* denied("This sign-in ended. Start a new login.");
    return { entry, login, key, grant, site: origin(login.website) };
  });

const transcript = (
  mailbox: string,
  hash: string,
  intent: Pick<typeof Code.Type, "id" | "recipient" | "issued" | "details">,
) =>
  JSON.stringify([
    mailbox,
    hash,
    intent.id,
    intent.recipient,
    intent.issued,
    intent.details.encapsulation,
    intent.details.body,
  ]);
const lifetime = 120000;

export const request_code = (
  remote: Api,
  user: Identity,
  device: string,
  target: Target,
  now: number,
) =>
  Effect.gen(function* () {
    const { recipient, secret } = yield* new_exchange;
    const credential = yield* token;
    const mailbox = user.profile.kem;
    const details = yield* wrap(mailbox, "code/" + recipient, utf8(JSON.stringify(target)));
    const request = { id: device, recipient, issued: now, details };
    const signature = yield* sign(
      user,
      "code-request",
      transcript(mailbox, digest(credential), request),
    );
    return yield* begin(remote, Code.make({ ...request, signature }), {
      recipient: mailbox,
      secret,
      credential: Redacted.make(credential),
    });
  });

export const inspect_code = (user: Identity, status: Status, request: Request, now: number) =>
  Effect.gen(function* () {
    const { intent, exchange } = request;
    if (
      intent._tag !== "Code" ||
      exchange.recipient !== user.profile.kem ||
      status.profile_id !== user.profile.id
    )
      return yield* integrity();
    const device = status.devices.find((d) => d.id === intent.id);
    if (
      !device ||
      device.id === status.device ||
      intent.issued < now - lifetime ||
      intent.issued > now + 30000
    )
      return yield* denied("The requesting device is no longer available.");
    yield* verify(
      user.profile,
      "code-request",
      transcript(exchange.recipient, exchange.credential_hash, intent),
      intent.signature,
    );
    const bytes = yield* unwrap(
      exchange.recipient,
      Redacted.value(user.decryption),
      "code/" + intent.recipient,
      intent.details,
    );
    const text = new TextDecoder().decode(bytes);
    bytes.fill(0);
    const code = yield* decode(
      Schema.fromJsonString(Target),
      text,
      "This code request is invalid.",
    );
    return { device, code };
  });

const message = (id: string, value: CodeValue) => JSON.stringify([id, value.code, value.expires]);
export const seal_code = (user: Identity, request: Request, value: CodeValue, now: number) =>
  Effect.gen(function* () {
    const { intent, exchange } = request;
    if (intent._tag !== "Code" || value.expires <= now || intent.issued < now - lifetime)
      return yield* denied("Request a new verification code.");
    const signature = yield* sign(user, "code-response", message(exchange.id, value));
    const plaintext = utf8(JSON.stringify({ value, signature }));
    return yield* wrap(intent.recipient, exchange.id, plaintext).pipe(
      Effect.ensuring(Effect.sync(() => plaintext.fill(0))),
    );
  });

export const finish_code = (user: Identity, pending: Pending, box: Box, key: Key, now: number) =>
  Effect.gen(function* () {
    if (
      pending.intent._tag !== "Code" ||
      pending.exchange.recipient !== user.profile.kem ||
      pending.intent.issued < now - lifetime
    )
      return yield* integrity();
    const reply = yield* decode(
      Schema.fromJsonString(Signed),
      yield* decrypt_reply(pending, box),
      "Invalid verification code response.",
    );
    const { value } = reply;
    yield* verify(
      user.profile,
      "code-response",
      message(pending.exchange.id, value),
      reply.signature,
    );
    if (
      value.expires <= now ||
      value.expires > now + key.period * 1000 + 30000 ||
      value.code.length !== key.digits ||
      value.expires % (key.period * 1000) !== 0
    )
      return yield* denied("This code has expired. Request a new one.");
    return value;
  });
