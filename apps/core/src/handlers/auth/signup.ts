import { Effect } from "effect";
import * as HttpRouter from "@effect/platform/HttpRouter";
import { register_route } from "../../http/register.ts";
import * as C from "../../contracts/v1.ts";
import { R } from "../../contracts/registry.ts";
import * as Signup from "../../services/signup.ts";
import { client_ip, decode_request, read_json_body } from "../../http/request.ts";
import { encode_ok } from "../../http/response.ts";
import { requester, session_fields, with_session } from "./oauth.ts";

const start = Effect.gen(function* () {
  const { email } = yield* decode_request(C.SignupStartReq, (yield* read_json_body).json);
  return encode_ok(C.SignupStartResp, yield* Signup.start(email, yield* client_ip));
});

const username = Effect.gen(function* () {
  const input = yield* decode_request(C.SignupUsernameReq, (yield* read_json_body).json);
  return encode_ok(C.SignupUsernameResp, yield* Signup.username(input, yield* client_ip));
});

const options = Effect.gen(function* () {
  const input = yield* decode_request(C.SignupOptionsReq, (yield* read_json_body).json);
  return encode_ok(C.PasskeyRegisterOptionsResp, yield* Signup.options(input));
});

const finish = Effect.gen(function* () {
  const input = yield* decode_request(C.SignupFinishReq, (yield* read_json_body).json);
  const session = yield* Signup.finish(input, yield* requester);
  return yield* with_session(encode_ok(C.MagicFinalizeResp, session_fields(session)), session);
});

export const router = HttpRouter.empty.pipe(
  register_route(R.signup_start, start),
  register_route(R.signup_username, username),
  register_route(R.signup_options, options),
  register_route(R.signup_finish, finish),
);
