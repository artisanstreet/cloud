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

export const router = HttpRouter.empty.pipe(
  register_route(R.version, version_handler),
  register_route(R.openapi, openapi_handler),
);
