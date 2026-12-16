import { Effect } from "effect";
import * as HttpRouter from "@effect/platform/HttpRouter";
import { register_route } from "../../http/register.ts";
import * as C from "../../contracts/v1.ts";
import { R } from "../../contracts/registry.ts";
import * as Passkeys from "../../services/passkeys.ts";
import { client_ip, decode_request, read_json_body } from "../../http/request.ts";
import { encode_ok } from "../../http/response.ts";
import { requester, session_fields, with_session } from "./oauth.ts";

const options_handler = Effect.gen(function* () {
  const data = yield* Passkeys.start_sign_in(yield* client_ip);
  return encode_ok(C.PasskeyOptionsResp, data);
});

const finish_handler = Effect.gen(function* () {
  const { json } = yield* read_json_body;
  const input = yield* decode_request(C.PasskeyFinishReq, json);
  const session = yield* Passkeys.finish_sign_in({ ...input, requester: yield* requester });
  return yield* with_session(encode_ok(C.MagicFinalizeResp, session_fields(session)), session);
});

export const router = HttpRouter.empty.pipe(
  register_route(R.passkey_options, options_handler),
  register_route(R.passkey_finish, finish_handler),
);
