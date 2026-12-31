import { Data, Effect, Match, Option } from "effect";
import { base64url_encode, random_bytes, sha256_bytes, sha256_hex } from "../../crypto.ts";
import {
  CONNECTION_ACCESS_TTL_SECONDS,
  CONNECTION_CODE_TTL_SECONDS,
  CONNECTION_REFRESH_GRACE_SECONDS,
  CONNECTION_REFRESH_TTL_SECONDS,
  RATE_WINDOW_SECONDS,
} from "../../constants.ts";
import type { AppRequest } from "../../contracts/connections.ts";
import { bad_request, forbidden, not_found } from "../../errors.ts";
import { new_id } from "../../ids.ts";
import { record } from "../../services/activity.ts";
import type { SessionPrincipal } from "../../services/auth.ts";
import { type AppConfig, AppConfigTag, DbTag, TxTag, db_run } from "../../services/deps.ts";
import { full_sign_in } from "../../services/desktop.ts";
import { check_budget } from "../../services/ratelimit.ts";
import { McpDelivery, RelayMcpTag } from "../../services/relay-mcp.ts";
import approve_client from "../../db/queries/connections/approve-client.sql";
import confirm_connection from "../../db/queries/connections/confirm.sql";
import find_access from "../../db/queries/connections/find-access.sql";
import get_client from "../../db/queries/connections/get-client.sql";
import insert_code from "../../db/queries/connections/insert-code.sql";
import insert_connection from "../../db/queries/connections/insert-connection.sql";
import insert_token from "../../db/queries/connections/insert-token.sql";
import list_by_account from "../../db/queries/connections/list-by-account.sql";
import reachable_machines from "../../db/queries/connections/reachable-machines.sql";
import register_client from "../../db/queries/connections/register-client.sql";
import revoke_connection from "../../db/queries/connections/revoke.sql";
import rotate_refresh from "../../db/queries/connections/rotate-refresh.sql";
import take_code from "../../db/queries/connections/take-code.sql";
import touch from "../../db/queries/connections/touch.sql";

export const SCOPE = "editor";
const NAME_LIMIT = 100;
const REGISTRATIONS_PER_WINDOW = 300;
const EDITOR_ORIGIN = "https://editor.artisan.st";
const SITE_ORIGIN = "https://artisan.st";
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["127.0.0.1", "localhost", "[::1]"]);

const bare = (origin: string) => origin.replace(/\/+$/, "");

export const addresses_of = (cfg: AppConfig) => {
  const issuer = bare(cfg.public_base_url);
  const editor = bare(cfg.editor_public_base_url ?? EDITOR_ORIGIN);
  return {
    issuer,
    resource: `${editor}/mcp`,
    resource_metadata: `${editor}/.well-known/oauth-protected-resource/mcp`,
    authorize: `${bare(cfg.auth_public_base_url ?? SITE_ORIGIN)}/auth/connect`,
    token: `${issuer}/oauth/token`,
    register: `${issuer}/oauth/register`,
  };
};

export class OauthRefusal extends Data.TaggedError("OauthRefusal")<{
  readonly error: "invalid_request" | "invalid_grant" | "invalid_client_metadata" | "invalid_target" | "unsupported_grant_type";
  readonly description: string;
}> {}

const refuse = (error: OauthRefusal["error"], description: string) => new OauthRefusal({ error, description });

const redirect_of = (raw: string): Option.Option<URL> =>
  Option.some(raw).pipe(
    Option.filter((value) => !value.includes("#") && URL.canParse(value)),
    Option.map((value) => new URL(value)),
    Option.filter((url) => url.username === "" && url.password === ""),
    Option.filter(
      (url) => url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname)),
    ),
  );

const portless = (url: URL) => `${url.hostname}${url.pathname}${url.search}`;

type Client = { readonly redirect_uris: ReadonlyArray<string | null> };

const redirect_matches = (registered: string, asked: string): boolean =>
  registered === asked ||
  Option.zipWith(
    redirect_of(registered),
    redirect_of(asked),
    (left, right) => left.protocol === "http:" && right.protocol === "http:" && portless(left) === portless(right),
  ).pipe(Option.getOrElse(() => false));

const returns_to = (client: Client, asked: string) =>
  client.redirect_uris.some((registered) => registered !== null && redirect_matches(registered, asked));

const printable = (value: string) => value.replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, NAME_LIMIT);

const code_hash_of = (code: string) => sha256_hex(`ast-core connection code v1:${code}`);
const token_hash_of = (token: string) => sha256_hex(`ast-core connection token v1:${token}`);
const after = (now_ms: number, seconds: number) => new Date(now_ms + seconds * 1000).toISOString();

export const register_app = (opts: {
  readonly name: string | undefined;
  readonly redirect_uris: ReadonlyArray<string>;
  readonly ip: string | null;
}) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const cfg = yield* AppConfigTag;
    const now_ms = cfg.now();
    yield* check_budget(`connection:register:${opts.ip ?? "unknown"}`, RATE_WINDOW_SECONDS, REGISTRATIONS_PER_WINDOW, now_ms);
    const redirects = yield* Option.all(opts.redirect_uris.map(redirect_of)).pipe(
      Effect.mapError(() => refuse("invalid_client_metadata", "every redirect URI must be https or loopback http")),
    );
    const name = printable(opts.name ?? "") || (redirects[0]?.hostname ?? "App");
    const id = new_id("app");
    yield* db_run(() => register_client.run(db, { id, name, redirect_uris: [...opts.redirect_uris] }));
    return {
      client_id: id,
      client_id_issued_at: Math.floor(now_ms / 1000),
      client_name: name,
      redirect_uris: opts.redirect_uris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none" as const,
    };
  });

const names_resource = (cfg: AppConfig, resource: string | undefined | null) =>
  resource === undefined || resource === null || bare(resource) === addresses_of(cfg).resource;

const answer_url = (cfg: AppConfig, request: AppRequest, params: Record<string, string>) => {
  const url = new URL(request.redirect_uri);
  const fields = {
    ...params,
    ...(request.state === undefined ? {} : { state: request.state }),
    iss: addresses_of(cfg).issuer,
  };
  for (const [name, value] of Object.entries(fields)) url.searchParams.set(name, value);
  return url.href;
};

const checked = (request: AppRequest) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const cfg = yield* AppConfigTag;
    const found = yield* db_run(() => get_client.run(db, { id: request.client_id }));
    const client = yield* Effect.fromNullable(found).pipe(Effect.mapError(() => not_found("unknown app")));
    if (!returns_to(client, request.redirect_uri)) {
      return yield* Effect.fail(bad_request("the app asked to return to an address it didn't register"));
    }
    if (!names_resource(cfg, request.resource)) {
      return yield* Effect.fail(bad_request("the app asked for a different server"));
    }
    return { client, cfg };
  });

export const preview = (request: AppRequest) =>
  Effect.map(checked(request), ({ client, cfg }) => ({
    name: client.name,
    destination: new URL(request.redirect_uri).hostname,
    decline_url: answer_url(cfg, request, { error: "access_denied" }),
  }));

export const approve = (principal: SessionPrincipal, request: AppRequest, ip: string | null) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    yield* full_sign_in(principal);
    const { client, cfg } = yield* checked(request);
    const now_ms = cfg.now();
    yield* check_budget(`connection:approve:${principal.account_id}`, RATE_WINDOW_SECONDS, 30, now_ms);
    const code = base64url_encode(random_bytes(32));
    yield* db_run(() => approve_client.run(db, { id: client.id, now: new Date(now_ms).toISOString() }));
    yield* db_run(() =>
      insert_code.run(db, {
        code_hash: code_hash_of(code),
        account_id: principal.account_id,
        client_id: client.id,
        redirect_uri: request.redirect_uri,
        challenge: request.code_challenge,
        expires_at: after(now_ms, CONNECTION_CODE_TTL_SECONDS),
      }),
    );
    yield* record(principal.account_id, "app.connected", { ip, detail: { name: client.name } });
    return { redirect_url: answer_url(cfg, request, { code }) };
  });

const issue_tokens = (connection_id: string, now_ms: number) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const access_token = `ast_app_${base64url_encode(random_bytes(32))}`;
    const refresh_token = `ast_ref_${base64url_encode(random_bytes(32))}`;
    yield* db_run(() =>
      insert_token.run(db, {
        token_hash: token_hash_of(access_token),
        connection_id,
        kind: "access",
        expires_at: after(now_ms, CONNECTION_ACCESS_TTL_SECONDS),
      }),
    );
    yield* db_run(() =>
      insert_token.run(db, {
        token_hash: token_hash_of(refresh_token),
        connection_id,
        kind: "refresh",
        expires_at: after(now_ms, CONNECTION_REFRESH_TTL_SECONDS),
      }),
    );
    return {
      access_token,
      token_type: "Bearer" as const,
      expires_in: CONNECTION_ACCESS_TTL_SECONDS,
      refresh_token,
      scope: SCOPE,
    };
  });

const field = (form: URLSearchParams, name: string) =>
  Option.fromNullable(form.get(name)).pipe(
    Option.filter((value) => value !== ""),
    Effect.mapError(() => refuse("invalid_request", `${name} is required`)),
  );

const redeem_code = (form: URLSearchParams, now_ms: number) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const client_id = yield* field(form, "client_id");
    const code = yield* field(form, "code");
    const redirect_uri = yield* field(form, "redirect_uri");
    const verifier = yield* field(form, "code_verifier");
    const taken = yield* db_run(() =>
      take_code.run(db, {
        code_hash: code_hash_of(code),
        client_id,
        redirect_uri,
        challenge: base64url_encode(sha256_bytes(verifier)),
        now: new Date(now_ms).toISOString(),
      }),
    );
    const { account_id } = yield* Effect.fromNullable(taken).pipe(
      Effect.mapError(() => refuse("invalid_grant", "the code is wrong, used or expired")),
    );
    const id = new_id("conn");
    yield* db_run(() => insert_connection.run(db, { id, account_id, client_id }));
    return yield* issue_tokens(id, now_ms);
  });

const redeem_refresh = (form: URLSearchParams, now_ms: number) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const client_id = yield* field(form, "client_id");
    const refresh_token = yield* field(form, "refresh_token");
    const rotated = yield* db_run(() =>
      rotate_refresh.run(db, {
        token_hash: token_hash_of(refresh_token),
        client_id,
        now: new Date(now_ms).toISOString(),
        retired_at: after(now_ms, CONNECTION_REFRESH_GRACE_SECONDS),
      }),
    );
    const { connection_id } = yield* Effect.fromNullable(rotated).pipe(
      Effect.mapError(() => refuse("invalid_grant", "the refresh token is wrong, replaced or expired")),
    );
    return yield* issue_tokens(connection_id, now_ms);
  });

export const redeem = (form: URLSearchParams) =>
  Effect.gen(function* () {
    const cfg = yield* AppConfigTag;
    const tx = yield* TxTag;
    if (!names_resource(cfg, form.get("resource"))) {
      return yield* Effect.fail(refuse("invalid_target", "the resource is not this MCP server"));
    }
    const now_ms = cfg.now();
    const outcome = yield* tx.transaction(
      Effect.either(
        Match.value(form.get("grant_type")).pipe(
          Match.when("authorization_code", () => redeem_code(form, now_ms)),
          Match.when("refresh_token", () => redeem_refresh(form, now_ms)),
          Match.orElse(() =>
            Effect.fail(refuse("unsupported_grant_type", "use authorization_code or refresh_token")),
          ),
        ),
      ),
    );
    return yield* outcome;
  });

export const connection_of = (token: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const cfg = yield* AppConfigTag;
    const now = new Date(cfg.now()).toISOString();
    const found = Option.fromNullable(
      yield* db_run(() => find_access.run(db, { token_hash: token_hash_of(token), now })),
    );
    if (Option.isSome(found)) yield* db_run(() => touch.run(db, { id: found.value.id, now }));
    return found;
  });

export const list_connections = (account_id: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    return { connections: yield* db_run(() => list_by_account.run(db, { account_id })) };
  });

export const revoke = (account_id: string, id: string, ip: string | null) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const found = yield* db_run(() => revoke_connection.run(db, { id, account_id }));
    const revoked = yield* Effect.fromNullable(found).pipe(Effect.mapError(() => not_found("no such connected app")));
    yield* record(account_id, "app.disconnected", { ip, detail: { name: revoked.name } });
    return { revoked: true };
  });

export const confirm = (account_id: string, id: string) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const found = yield* db_run(() => confirm_connection.run(db, { id, account_id }));
    const connection = yield* Effect.fromNullable(found).pipe(
      Effect.mapError(() => forbidden("that app is not connected to this account")),
    );
    return { account_id, id: connection.id, name: connection.name };
  });

const keeps_looking = (delivery: McpDelivery) =>
  McpDelivery.$is("Offline")(delivery) || McpDelivery.$is("Outdated")(delivery);

const more_telling = (left: McpDelivery, right: McpDelivery) => (McpDelivery.$is("Offline")(right) ? left : right);

export const deliver = (connection: { readonly id: string; readonly account_id: string }, message: unknown) =>
  Effect.gen(function* () {
    const { db } = yield* DbTag;
    const relay = yield* RelayMcpTag;
    const machines = yield* db_run(() => reachable_machines.run(db, { account_id: connection.account_id }));
    return yield* Effect.reduce(machines, McpDelivery.Offline() as McpDelivery, (known, machine) =>
      keeps_looking(known)
        ? relay
            .deliver({ account_id: connection.account_id, machine_id: machine.id, connection: connection.id, message })
            .pipe(Effect.map((next) => more_telling(known, next)))
        : Effect.succeed(known),
    );
  });
