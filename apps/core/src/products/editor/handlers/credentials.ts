import { Effect } from "effect";
import * as HttpRouter from "@effect/platform/HttpRouter";
import { register_route } from "../../../http/register.ts";
import { R } from "../../../contracts/registry.ts";
import * as C from "../../../contracts/editor/credentials.ts";
import { decode_request } from "../../../http/request.ts";
import { encode_ok } from "../../../http/response.ts";
import { list, read, renew, unlock, write } from "../credentials.ts";
import { machine_request } from "./machine.ts";

const catalog = Effect.gen(function* () {
  const { principal, json } = yield* machine_request;
  yield* decode_request(C.List, json);
  return encode_ok(C.Catalog, yield* list(principal));
});

const key = Effect.gen(function* () {
  const { principal, json } = yield* machine_request;
  yield* decode_request(C.List, json);
  return encode_ok(C.Key, yield* unlock(principal));
});

const release = Effect.gen(function* () {
  const { principal, json } = yield* machine_request;
  const input = yield* decode_request(C.Read, json);
  return encode_ok(C.Released, yield* read(principal, input));
});

const change = Effect.gen(function* () {
  const { principal, json } = yield* machine_request;
  const input = yield* decode_request(C.Write, json);
  return encode_ok(C.Receipt, yield* write(principal, input));
});

const reserve = Effect.gen(function* () {
  const { principal, json } = yield* machine_request;
  const input = yield* decode_request(C.Read, json);
  return encode_ok(C.Lease, yield* renew(principal, input));
});

export const router = HttpRouter.empty.pipe(
  register_route(R.credentials_list, catalog),
  register_route(R.credentials_key, key),
  register_route(R.credentials_read, release),
  register_route(R.credentials_write, change),
  register_route(R.credentials_renew, reserve),
);
