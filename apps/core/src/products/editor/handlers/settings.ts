import { Effect } from "effect";
import * as HttpRouter from "@effect/platform/HttpRouter";
import { register_route } from "../../../http/register.ts";
import { R } from "../../../contracts/registry.ts";
import * as C from "../../../contracts/editor/settings.ts";
import { decode_request } from "../../../http/request.ts";
import { encode_ok } from "../../../http/response.ts";
import { pull, push, unlock } from "../settings.ts";
import { machine_request } from "./machine.ts";

const key = Effect.gen(function* () {
  const { principal, json } = yield* machine_request;
  yield* decode_request(C.Unlock, json);
  return encode_ok(C.Key, yield* unlock(principal));
});

const changes = Effect.gen(function* () {
  const { principal, json } = yield* machine_request;
  const input = yield* decode_request(C.Pull, json);
  return encode_ok(C.Changes, yield* pull(principal, input));
});

const edits = Effect.gen(function* () {
  const { principal, json } = yield* machine_request;
  const input = yield* decode_request(C.Push, json);
  return encode_ok(C.Pushed, yield* push(principal, input));
});

export const router = HttpRouter.empty.pipe(
  register_route(R.settings_key, key),
  register_route(R.settings_pull, changes),
  register_route(R.settings_push, edits),
);
