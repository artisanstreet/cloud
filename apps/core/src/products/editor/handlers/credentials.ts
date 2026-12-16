import { Effect } from "effect";
import * as HttpRouter from "@effect/platform/HttpRouter";
import { register_route } from "../../../http/register.ts";
import { R } from "../../../contracts/registry.ts";
import * as C from "../../../contracts/editor/credentials.ts";
import { decode_request, parse_json_text, proof_for_machine, require_json_content_type } from "../../../http/request.ts";
import { encode_ok } from "../../../http/response.ts";
import { list, read, unlock, write } from "../credentials.ts";

const request = Effect.gen(function* () {
  yield* require_json_content_type;
  const { principal, raw_body } = yield* proof_for_machine;
  return { principal, json: yield* parse_json_text(raw_body) };
});

const catalog = Effect.gen(function* () {
  const { principal, json } = yield* request;
  yield* decode_request(C.List, json);
  return encode_ok(C.Catalog, yield* list(principal));
});

const key = Effect.gen(function* () {
  const { principal, json } = yield* request;
  yield* decode_request(C.List, json);
  return encode_ok(C.Key, yield* unlock(principal));
});

const release = Effect.gen(function* () {
  const { principal, json } = yield* request;
  const input = yield* decode_request(C.Read, json);
  return encode_ok(C.Released, yield* read(principal, input));
});

const change = Effect.gen(function* () {
  const { principal, json } = yield* request;
  const input = yield* decode_request(C.Write, json);
  return encode_ok(C.Receipt, yield* write(principal, input));
});

export const router = HttpRouter.empty.pipe(
  register_route(R.credentials_list, catalog),
  register_route(R.credentials_key, key),
  register_route(R.credentials_read, release),
  register_route(R.credentials_write, change),
);
