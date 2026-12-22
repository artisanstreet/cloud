import { Effect } from "effect";
import * as HttpRouter from "@effect/platform/HttpRouter";
import * as HttpServerResponse from "@effect/platform/HttpServerResponse";
import { register_route } from "../http/register.ts";
import * as C from "../contracts/v1.ts";
import { R } from "../contracts/registry.ts";
import { encode_ok } from "../http/response.ts";
import openapi_doc from "../../contracts/v1.openapi.json";

const version_handler = Effect.gen(function* () {
  const res = encode_ok(C.VersionResp, {
    api: "1",
    contracts: "1.0.0",
    openapi: "/v1/openapi.json",
  });
  return res.pipe(HttpServerResponse.setHeader("Cache-Control", "public, max-age=60"));
});

const openapi_handler = Effect.gen(function* () {
  return HttpServerResponse.unsafeJson(openapi_doc, { status: 200 }).pipe(
    HttpServerResponse.setHeader("Cache-Control", "public, max-age=300"),
  );
});

const mcp_client_document = encode_ok(C.McpClientDocument, {
  client_id: "https://api.artisan.st/.well-known/mcp-client.json",
  client_name: "Artisan",
  client_uri: "https://artisan.st",
  redirect_uris: [33418, 33419, 33420, 33421].map((port) => `http://127.0.0.1:${port}/callback`),
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  token_endpoint_auth_method: "none",
}).pipe(HttpServerResponse.setHeader("Cache-Control", "public, max-age=3600"));

export const router = HttpRouter.empty.pipe(
  register_route(R.version, version_handler),
  register_route(R.openapi, openapi_handler),
  register_route(R.mcp_client_document, Effect.succeed(mcp_client_document)),
);
