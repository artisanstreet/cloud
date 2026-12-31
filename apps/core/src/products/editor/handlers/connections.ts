import { Effect, Either, Match, Option, Schema } from "effect";
import * as HttpRouter from "@effect/platform/HttpRouter";
import * as HttpServerRequest from "@effect/platform/HttpServerRequest";
import * as HttpServerResponse from "@effect/platform/HttpServerResponse";
import * as Headers from "@effect/platform/Headers";
import * as A from "../../../contracts/connections.ts";
import { R } from "../../../contracts/registry.ts";
import {
  bearer_of,
  client_ip,
  decode_request,
  parse_json_text,
  proof_for_machine,
  read_json_body,
  read_raw_body,
  require_json_content_type,
  session_for_mutation,
  session_of,
} from "../../../http/request.ts";
import { register_route } from "../../../http/register.ts";
import { encode_ok } from "../../../http/response.ts";
import { AppConfigTag } from "../../../services/deps.ts";
import { McpDelivery } from "../../../services/relay-mcp.ts";
import { bad_request } from "../../../errors.ts";
import * as Connections from "../connections.ts";

const oauth_refused = (refusal: Connections.OauthRefusal) =>
  HttpServerResponse.unsafeJson(
    { error: refusal.error, error_description: refusal.description },
    { status: 400 },
  );

const server_handler = Effect.map(AppConfigTag, (cfg) => {
  const addresses = Connections.addresses_of(cfg);
  return encode_ok(A.ServerMetadata, {
    issuer: addresses.issuer,
    authorization_endpoint: addresses.authorize,
    token_endpoint: addresses.token,
    registration_endpoint: addresses.register,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [Connections.SCOPE],
    authorization_response_iss_parameter_supported: true,
  });
});

const resource_handler = Effect.map(AppConfigTag, (cfg) => {
  const addresses = Connections.addresses_of(cfg);
  return encode_ok(A.ResourceMetadata, {
    resource: addresses.resource,
    resource_name: "Artisan Editor",
    authorization_servers: [addresses.issuer],
    scopes_supported: [Connections.SCOPE],
    bearer_methods_supported: ["header"],
  });
});

const register_handler = Effect.gen(function* () {
  const { json } = yield* read_json_body;
  const input = yield* Schema.decodeUnknown(A.RegisterReq)(json).pipe(
    Effect.mapError(
      () => new Connections.OauthRefusal({ error: "invalid_client_metadata", description: "redirect_uris is required" }),
    ),
  );
  const registered = yield* Connections.register_app({
    name: input.client_name,
    redirect_uris: input.redirect_uris,
    ip: yield* client_ip,
  });
  return encode_ok(A.RegisterResp, registered, 201);
}).pipe(Effect.catchTag("OauthRefusal", (refusal) => Effect.succeed(oauth_refused(refusal))));

const token_handler = Effect.gen(function* () {
  const req = yield* HttpServerRequest.HttpServerRequest;
  const content_type = Option.getOrElse(Headers.get(req.headers, "content-type"), () => "");
  if (!content_type.includes("application/x-www-form-urlencoded")) {
    return yield* Effect.fail(
      new Connections.OauthRefusal({ error: "invalid_request", description: "send a form-encoded body" }),
    );
  }
  const form = new URLSearchParams(yield* read_raw_body);
  return encode_ok(A.TokenResp, yield* Connections.redeem(form));
}).pipe(Effect.catchTag("OauthRefusal", (refusal) => Effect.succeed(oauth_refused(refusal))));

const preview_handler = Effect.gen(function* () {
  yield* session_for_mutation;
  const { json } = yield* read_json_body;
  const request = yield* decode_request(A.AppRequest, json);
  return encode_ok(A.PreviewResp, yield* Connections.preview(request));
});

const approve_handler = Effect.gen(function* () {
  const principal = yield* session_for_mutation;
  const { json } = yield* read_json_body;
  const request = yield* decode_request(A.AppRequest, json);
  return encode_ok(A.ApproveResp, yield* Connections.approve(principal, request, yield* client_ip));
});

const list_handler = Effect.gen(function* () {
  const { principal } = yield* session_of;
  return encode_ok(A.ListResp, yield* Connections.list_connections(principal.account_id));
});

const revoke_handler = Effect.gen(function* () {
  const principal = yield* session_for_mutation;
  const { params } = yield* HttpRouter.RouteContext;
  return encode_ok(A.RevokeResp, yield* Connections.revoke(principal.account_id, params["id"] ?? "", yield* client_ip));
});

const confirm_handler = Effect.gen(function* () {
  const { principal, raw_body } = yield* proof_for_machine;
  yield* require_json_content_type;
  const input = yield* decode_request(A.ConfirmReq, yield* parse_json_text(raw_body));
  return encode_ok(A.ConfirmResp, yield* Connections.confirm(principal.account_id, input.connection));
});

const RpcRequest = Schema.Struct({ id: Schema.Union(Schema.String, Schema.Number) });
const request_id_of = (message: unknown) =>
  Schema.decodeUnknownOption(RpcRequest)(message).pipe(Option.map(({ id }) => id));

const rpc_error = (id: string | number | null, code: number, message: string, status = 200) =>
  HttpServerResponse.unsafeJson({ jsonrpc: "2.0", id, error: { code, message } }, { status });

const accepted = HttpServerResponse.empty({ status: 202 });

const undelivered = (message: unknown, reason: string) =>
  Option.match(request_id_of(message), {
    onNone: () => accepted,
    onSome: (id) => rpc_error(id, -32000, reason),
  });

const reason_of = Match.type<Exclude<McpDelivery, { readonly _tag: "Answered" }>>().pipe(
  Match.tagsExhaustive({
    Offline: () => "None of your computers is online. Start Artisan on one of them and try again.",
    Outdated: () => "Artisan on your computer is too old for connected apps. Update it and try again.",
    OverQuota: () => "This account has used its remote transfer for this month.",
    Lost: ({ reason }) =>
      `Your computer didn't answer (${reason}). It may still have done what was asked, so check first.`,
  }),
);

const sign_in_first = Effect.map(AppConfigTag, (cfg) =>
  HttpServerResponse.unsafeJson({ error: "invalid_token" }, { status: 401 }).pipe(
    HttpServerResponse.setHeader(
      "WWW-Authenticate",
      `Bearer resource_metadata="${Connections.addresses_of(cfg).resource_metadata}", scope="${Connections.SCOPE}"`,
    ),
  ),
);

const mcp_handler = Effect.gen(function* () {
  const req = yield* HttpServerRequest.HttpServerRequest;
  const connection = yield* Option.match(bearer_of(req), {
    onNone: () => Effect.succeedNone,
    onSome: Connections.connection_of,
  });
  if (Option.isNone(connection)) return yield* sign_in_first;
  const raw = yield* read_raw_body;
  if (raw === "") return yield* Effect.fail(bad_request("an MCP message is required"));
  const parsed = yield* Effect.either(parse_json_text(raw));
  if (Either.isLeft(parsed)) return rpc_error(null, -32700, "That isn't JSON.", 400);
  const message = parsed.right;
  const delivery = yield* Connections.deliver(connection.value, message);
  if (!McpDelivery.$is("Answered")(delivery)) return undelivered(message, reason_of(delivery));
  return delivery.reply === null ? accepted : HttpServerResponse.unsafeJson(delivery.reply);
});

export const router = HttpRouter.empty.pipe(
  register_route(R.oauth_server, server_handler),
  register_route(R.oauth_register, register_handler),
  register_route(R.oauth_token, token_handler),
  register_route(R.mcp_resource, resource_handler),
  register_route(R.mcp_call, mcp_handler),
  register_route(R.connection_preview, preview_handler),
  register_route(R.connection_approve, approve_handler),
  register_route(R.connection_list, list_handler),
  register_route(R.connection_revoke, revoke_handler),
  register_route(R.connection_confirm, confirm_handler),
);
