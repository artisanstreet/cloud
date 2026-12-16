import { Effect } from "effect";
import * as HttpRouter from "@effect/platform/HttpRouter";
import { register_route } from "../http/register.ts";
import * as C from "../contracts/v1.ts";
import { R } from "../contracts/registry.ts";
import * as Passkeys from "../services/passkeys.ts";
import { client_ip, decode_request, read_json_body, session_for_mutation, session_of } from "../http/request.ts";
import { encode_ok } from "../http/response.ts";

const list_handler = Effect.gen(function* () {
  const { principal } = yield* session_of;
  return encode_ok(C.PasskeyListResp, yield* Passkeys.list_passkeys(principal.account_id));
});

const options_handler = Effect.gen(function* () {
  const principal = yield* session_for_mutation;
  const { json } = yield* read_json_body;
  const input = yield* decode_request(C.PasskeyStepUpReq, json);
  return encode_ok(C.PasskeyRegisterOptionsResp, yield* Passkeys.start_registration(principal, input.totp_code));
});

const register_handler = Effect.gen(function* () {
  const principal = yield* session_for_mutation;
  const { json } = yield* read_json_body;
  const input = yield* decode_request(C.PasskeyRegisterReq, json);
  const data = yield* Passkeys.finish_registration({
    ...input,
    account_id: principal.account_id,
    ip: yield* client_ip });
  return encode_ok(C.PasskeyRegisterResp, data);
});

const revoke_handler = Effect.gen(function* () {
  const principal = yield* session_for_mutation;
  const params = yield* HttpRouter.RouteContext.pipe(Effect.map((ctx) => ctx.params));
  const { json } = yield* read_json_body;
  const input = yield* decode_request(C.PasskeyStepUpReq, json);
  const data = yield* Passkeys.revoke_passkey(principal, params["id"] ?? "", input.totp_code, yield* client_ip);
  return encode_ok(R.passkey_revoke.response_schema, data);
});

export const router = HttpRouter.empty.pipe(
  register_route(R.passkey_list, list_handler),
  register_route(R.passkey_register_options, options_handler),
  register_route(R.passkey_register, register_handler),
  register_route(R.passkey_revoke, revoke_handler),
);
