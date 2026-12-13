import { Effect, Redacted, Schema } from "effect";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { equalBytes } from "@noble/ciphers/utils.js";
import { utf8ToBytes as utf8 } from "@noble/hashes/utils.js";
import { base64urlnopad as base64 } from "@scure/base";
import { encoded, fingerprint, new_exchange, token, wrap } from "./crypto.ts";
import { digest } from "./protocol.ts";
import { decode, denied, invalid, integrity } from "./error.ts";
import type { Session } from "./session.ts";
import { type Api } from "./api.ts";
import {
  type Entry,
  type Access,
  BrowserGrant,
  member_role,
  permission,
  counter,
  uuid,
} from "./model.ts";
import {
  type Request,
  type Pending,
  Website,
  begin,
  lookup,
  receive,
  decrypt_reply,
} from "./exchange.ts";
import { Change, origin } from "./items.ts";

const action = Schema.Literals(["login", "factor"]);
export type Use = typeof action.Type;
export const Ticket = Schema.Struct({
  recipient: encoded(2091, 2091),
  secret: fingerprint,
  tab: Schema.Int,
  vault: uuid,
  grant: BrowserGrant,
  factor_until: counter,
  seen: Schema.Array(fingerprint).check(Schema.isBetweenLength(1, 32)),
});
export type Ticket = typeof Ticket.Type;
const Receipt = Schema.Struct({
  state: Schema.Literals(["filled", "ended"]),
  request: fingerprint,
  site: Schema.String,
  action,
  expires: counter,
  factor_until: counter,
  credentials: Schema.Boolean,
  factors: Schema.Boolean,
  continuation: Schema.NullOr(fingerprint),
});
export type Agent = {
  readonly recipient: string;
  readonly secret: Redacted.Redacted<Uint8Array>;
  readonly continuation: Redacted.Redacted<string> | null;
  readonly expires: number;
  readonly factor_until: number;
  readonly credentials: boolean;
  readonly factors: boolean;
};
export type Action = Pick<BrowserGrant, "agent" | "thread" | "site"> & { readonly action: Use };
export type Consent = Pick<BrowserGrant, "credentials" | "factors">;
export type Scope = {
  readonly tab: number;
  readonly actor: string;
  readonly device: string;
  readonly entry: Entry;
  readonly access: Access;
  readonly browsers: readonly BrowserGrant[];
};
const proof = (action: Action, recipient: string, hash: string, secret: string) => {
  const message = JSON.stringify([
    "agent/fill/v2",
    action.agent,
    action.thread,
    action.site,
    action.action,
    recipient,
    hash,
  ]);
  return base64.encode(hmac(sha256, base64.decode(secret), utf8(message)));
};

const handoff_prefix = "#artisan-passwords=";
export const handoff_link = (page: string, id: string) => {
  const url = URL.parse(page);
  if (!url || !origin(page) || url.search || url.hash || !Schema.is(fingerprint)(id)) return null;
  url.hash = handoff_prefix + id;
  return url.href;
};

export const handoff_reference = (page: string) => {
  const url = URL.parse(page);
  if (!url || !origin(page) || !url.hash.startsWith(handoff_prefix)) return null;
  const id = url.hash.slice(handoff_prefix.length);
  return Schema.is(fingerprint)(id) ? id : null;
};

export const first_login = (remote: Api, session: Session, site: string, reference: string) =>
  Effect.gen(function* () {
    const link = session.preferences.connection;
    if (!link || !Schema.is(fingerprint)(reference)) return null;
    const { intent } = yield* lookup(remote, link, reference);
    return intent._tag === "Website" &&
      intent.action === "login" &&
      intent.site === site &&
      !intent.proof
      ? reference
      : null;
  });

export const request_fill = (remote: Api, action: Action, existing?: Agent) =>
  Effect.gen(function* () {
    if (origin(action.site) !== action.site)
      return yield* invalid("Select a secure website origin.");
    const now = Date.now();
    const channel =
      existing?.continuation &&
      existing.expires > now &&
      (action.action === "factor" || existing.credentials)
        ? existing
        : null;
    if (action.action === "factor" && (!channel || channel.factor_until <= now))
      return yield* denied(
        "Fill a login on this site and check its receipt first. A verification code is available for one sign-in only.",
      );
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
    !(intent.action === "login"
      ? login.password || login.username
      : login.otp || login.authenticator) ||
    permission(access.policy, entry, "credentials") === "Never"
  )
    return "Never";
  return intent.action === "login"
    ? permission(access.policy, entry, "credentials")
    : code_policy(access, entry);
};

export const code_policy = (access: Access, entry: Entry) => {
  const login = entry.fields.content;
  if (
    login._tag !== "Login" ||
    (!login.otp && !login.authenticator) ||
    permission(access.policy, entry, "credentials") === "Never"
  )
    return "Never";
  const policy = permission(access.policy, entry, "factors");
  return login.authenticator && policy === "Always" ? "Ask" : policy;
};

const signing_window = 300000;
const session_limit = 900000;
const may_record = (scope: Scope) => {
  const role = member_role(scope.access, scope.actor);
  return role === "Owner" || role === "Editor";
};
export const authorize = (request: Request, scope: Scope, consent: Consent, now: number) =>
  Effect.gen(function* () {
    const intent = request.intent;
    if (
      intent._tag !== "Website" ||
      intent.action !== "login" ||
      scope.tab < 0 ||
      !may_record(scope)
    )
      return yield* denied("Choose a login you can approve.");
    const policy = candidate(intent, scope.access, scope.entry);
    const codes = code_policy(scope.access, scope.entry);
    if (
      policy === "Never" ||
      (consent.credentials && policy !== "Always") ||
      (consent.factors && codes !== "Always")
    )
      return yield* denied("Review the agent permissions again.");
    if (!consent.credentials && codes === "Never") return null;
    if (scope.browsers.filter((grant) => grant.expires > now).length >= 64)
      return yield* denied("Revoke an existing session first.");
    const expires = now + (consent.credentials ? session_limit : signing_window);
    return Ticket.make({
      tab: scope.tab,
      vault: scope.access.vault,
      grant: BrowserGrant.make({
        id: yield* token,
        actor: scope.actor,
        device: scope.device,
        site: intent.site,
        agent: intent.agent,
        thread: intent.thread,
        entry: scope.entry.id,
        ...consent,
        expires,
      }),
      recipient: request.exchange.recipient,
      secret: yield* token,
      factor_until: codes === "Never" ? 0 : Math.min(expires, now + signing_window),
      seen: [request.exchange.id],
    });
  });

export const registered = (ticket: Ticket, scope: Scope, now: number) => {
  const grant = ticket.grant;
  if (
    !may_record(scope) ||
    ticket.tab < 0 ||
    ticket.tab !== scope.tab ||
    ticket.vault !== scope.access.vault ||
    grant.entry !== scope.entry.id ||
    grant.device !== scope.device ||
    grant.actor !== scope.actor ||
    now >= grant.expires
  )
    return false;
  return scope.browsers.some(
    (item) =>
      item.id === grant.id &&
      item.site === grant.site &&
      item.entry === grant.entry &&
      item.agent === grant.agent &&
      item.thread === grant.thread &&
      item.credentials === grant.credentials &&
      item.factors === grant.factors &&
      item.actor === grant.actor &&
      item.device === grant.device &&
      item.expires === grant.expires,
  );
};

export const addressed = (ticket: Ticket, request: Request) => {
  const { intent, exchange } = request;
  if (
    intent._tag !== "Website" ||
    !intent.proof ||
    ticket.recipient !== exchange.recipient ||
    ticket.grant.agent !== intent.agent ||
    ticket.grant.thread !== intent.thread ||
    ticket.grant.site !== intent.site
  )
    return false;
  const expected = proof(intent, exchange.recipient, exchange.credential_hash, ticket.secret);
  return equalBytes(utf8(expected), utf8(intent.proof));
};

export const follows = (ticket: Ticket, request: Request, scope: Scope, now: number) => {
  const { exchange, intent } = request;
  if (
    intent._tag !== "Website" ||
    ticket.seen.includes(exchange.id) ||
    ticket.seen.length >= 32 ||
    !registered(ticket, scope, now) ||
    (intent.action === "factor" && now >= ticket.factor_until) ||
    candidate(intent, scope.access, scope.entry) === "Never"
  )
    return false;
  return addressed(ticket, request);
};

export const permitted = (ticket: Ticket, request: Request, scope: Scope, now: number) => {
  const { intent } = request;
  return (
    intent._tag === "Website" &&
    follows(ticket, request, scope, now) &&
    (intent.action === "login" ? ticket.grant.credentials : ticket.grant.factors) &&
    candidate(intent, scope.access, scope.entry) === "Always"
  );
};

export const advance = (ticket: Ticket, request: Request, scope: Scope, now: number) =>
  Effect.gen(function* () {
    if (request.intent._tag !== "Website" || !follows(ticket, request, scope, now))
      return yield* denied("Start a new login in this tab before requesting a code.");
    if (!ticket.grant.credentials || ticket.seen.length >= 31) return null;
    return Ticket.make({
      ...ticket,
      secret: yield* token,
      factor_until:
        request.intent.action === "login" && code_policy(scope.access, scope.entry) !== "Never"
          ? Math.min(now + signing_window, ticket.grant.expires)
          : 0,
      seen: [...ticket.seen, request.exchange.id],
    });
  });

export const waiting_for_approval = (remote: Api, session: Session, tickets: readonly Ticket[]) =>
  Effect.gen(function* () {
    const connection = session.preferences.connection;
    if (!connection) return null;
    for (const ticket of tickets) {
      const local = session.vaults.find((v) => v.packet.access.vault === ticket.vault);
      const entry = local?.vault.entries.find((item) => item.id === ticket.grant.entry);
      if (!local || !entry) continue;
      const scope = {
        tab: ticket.tab,
        device: connection.device,
        actor: session.user.profile.id,
        entry,
        access: local.packet.access,
        browsers: local.vault.browsers ?? [],
      };
      if (!registered(ticket, scope, Date.now())) continue;
      for (const { id } of yield* remote.waiting(connection, ticket.recipient)) {
        if (ticket.seen.includes(id)) continue;
        const request = yield* lookup(remote, connection, id).pipe(
          Effect.orElseSucceed(() => null),
        );
        const now = Date.now();
        if (
          request &&
          follows(ticket, request, scope, now) &&
          !permitted(ticket, request, scope, now)
        )
          return id;
      }
    }
    return null;
  });

export const activity = (
  request: Request,
  entry: Entry,
  prior: Ticket | null,
  ticket: Ticket | null,
) => {
  const { intent } = request;
  if (intent._tag !== "Website")
    return Change.Audit({ action: "Reviewed request", subject: entry.fields.title });
  const action = intent.action === "login" ? "Filled login" : "Filled verification code";
  const subject = [
    entry.fields.title,
    intent.site,
    intent.agent,
    intent.thread,
    (ticket ?? prior)?.grant.id.slice(0, 12),
  ]
    .filter(Boolean)
    .join(" · ");
  if (!prior && ticket) return Change.Browser({ grant: ticket.grant, action, subject });
  if (prior && !ticket) return Change.EndBrowser({ id: prior.grant.id, action, subject });
  return Change.Audit({ action, subject });
};

export const complete = (
  request: Request,
  ticket: Ticket | null,
  state: "ended" | "filled" = "filled",
) =>
  Effect.gen(function* () {
    if (request.intent._tag !== "Website") return yield* integrity();
    const receipt = Receipt.make({
      state,
      request: request.exchange.id,
      site: request.intent.site,
      action: request.intent.action,
      expires: ticket?.grant.expires ?? 0,
      factor_until: ticket?.factor_until ?? 0,
      credentials: ticket?.grant.credentials ?? false,
      factors: ticket?.grant.factors ?? false,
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
    if (receipt.state === "ended")
      return yield* denied(
        "The browser session was revoked or the login changed. Start a fresh login for a new approval.",
      );
    return {
      recipient: pending.exchange.recipient,
      secret: pending.secret,
      continuation: receipt.continuation ? Redacted.make(receipt.continuation) : null,
      expires: receipt.expires,
      factor_until: receipt.factor_until,
      credentials: receipt.credentials,
      factors: receipt.factors,
    };
  });
