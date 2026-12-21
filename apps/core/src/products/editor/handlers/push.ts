import { Effect } from "effect";
import * as HttpRouter from "@effect/platform/HttpRouter";
import * as C from "../../../contracts/editor/push.ts";
import { R } from "../../../contracts/registry.ts";
import { register_route } from "../../../http/register.ts";
import {
  decode_request,
  read_json_body,
  session_for_mutation,
  session_of,
} from "../../../http/request.ts";
import { encode_ok } from "../../../http/response.ts";
import { machine_request } from "./machine.ts";
import { notify, register, status } from "../push/subscriptions.ts";
import { providers } from "../push/providers.ts";

const configuration = Effect.gen(function* () {
  yield* session_of;
  const { apple, web } = yield* providers;
  return encode_ok(C.Providers, { apple: apple !== null, web_key: web?.publicKey ?? null });
});

const update = Effect.gen(function* () {
  const session = yield* session_for_mutation;
  const { json } = yield* read_json_body;
  yield* register(session, yield* decode_request(C.Registration, json));
  return encode_ok(C.Accepted, { accepted: true });
});

const enabled = Effect.gen(function* () {
  const { principal, json } = yield* machine_request;
  yield* decode_request(C.Check, json);
  return encode_ok(C.Status, yield* status(principal));
});

const alert = Effect.gen(function* () {
  const { principal, json } = yield* machine_request;
  yield* notify(principal, yield* decode_request(C.Alert, json));
  return encode_ok(C.Accepted, { accepted: true });
});

export const router = HttpRouter.empty.pipe(
  register_route(R.push_providers, configuration),
  register_route(R.push_register, update),
  register_route(R.push_status, enabled),
  register_route(R.push_notify, alert),
);
