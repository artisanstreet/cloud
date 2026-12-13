import * as HttpServerRequest from "@effect/platform/HttpServerRequest";
import * as Phone from "../../services/phone.ts";
import * as Auth from "../../services/auth.ts";
import * as SignIn from "../../services/sign-in.ts";
import { forbidden } from "../../errors.ts";
import { Effect } from "effect";
import * as HttpRouter from "@effect/platform/HttpRouter";
import * as C from "../../contracts/passwords.ts";
import { R } from "../../contracts/registry.ts";
import {
  client_ip,
  decode_request,
  read_json_body,
  session_for_mutation,
  session_of,
} from "../../http/request.ts";
import { encode_ok } from "../../http/response.ts";
import { register_route } from "../../http/register.ts";
import {
  device,
  phone,
  load_account,
  load_profile,
  register_identity,
  revoke_device,
  status,
} from "./devices.ts";
import { read, write, transfer, remove_vault, deletion } from "./vaults.ts";
import { authorize, approved, connect } from "./links.ts";
import { start, details, decide, poll, release, requests } from "./exchanges.ts";

const account_handler = Effect.gen(function* () {
  return encode_ok(C.Account, yield* load_account((yield* session_of).principal.account_id));
});

const enroll_handler = Effect.gen(function* () {
  const principal = yield* session_for_mutation;
  const input = yield* decode_request(C.Enroll, (yield* read_json_body).json);
  return encode_ok(C.Receipt, yield* register_identity(principal.account_id, input));
});

const authorize_handler = Effect.gen(function* () {
  const principal = yield* session_for_mutation;
  const input = yield* decode_request(C.Authorization, (yield* read_json_body).json);
  return encode_ok(C.Lookup, yield* authorize(principal.account_id, input));
});

const approved_handler = Effect.gen(function* () {
  const input = yield* decode_request(C.Linking, (yield* read_json_body).json);
  return encode_ok(C.Approval, yield* approved(input, yield* client_ip));
});

const connect_handler = Effect.gen(function* () {
  const input = yield* decode_request(C.Connect, (yield* read_json_body).json);
  return encode_ok(C.Receipt, yield* connect(input, yield* client_ip));
});

const source = Effect.gen(function* () {
  const req = yield* HttpServerRequest.HttpServerRequest;
  return { agent: req.headers["user-agent"] ?? null, country: req.headers["cf-ipcountry"] };
});

const phone_handler = Effect.gen(function* () {
  const active = yield* phone;
  return encode_ok(C.Phone, yield* Phone.inbox(active.account_id, active.id));
});

const setup_handler = Effect.gen(function* () {
  const principal = yield* session_for_mutation;
  const input = yield* decode_request(C.PhoneSetup, (yield* read_json_body).json);
  if (input.action === "enable" && principal.totp_enrolled && !principal.totp_verified_at)
    return yield* Effect.fail(forbidden("sign in again with your authenticator"));
  return encode_ok(C.Progress, yield* Phone.setup(principal.account_id, input, yield* source));
});

const progress_handler = Effect.gen(function* () {
  const principal = yield* session_for_mutation;
  const input = yield* decode_request(C.Lookup, (yield* read_json_body).json);
  return encode_ok(C.Progress, yield* Phone.setup_progress(principal.account_id, input.id));
});

const answer_handler = Effect.gen(function* () {
  const active = yield* phone;
  const input = yield* decode_request(C.PhoneAnswer, (yield* read_json_body).json);
  return encode_ok(C.Lookup, yield* Phone.respond(active.account_id, active.id, input));
});

const authentication_handler = Effect.gen(function* () {
  const { id, secret } = yield* decode_request(C.PhoneLogin, (yield* read_json_body).json);
  const initiate = id.startsWith("logreq_") ? Auth.phone_login : SignIn.phone_login;
  return encode_ok(C.PhoneLoginResult, yield* initiate(id, secret, yield* source));
});

const status_handler = Effect.gen(function* () {
  return encode_ok(C.Status, yield* status);
});

const revoke_handler = Effect.gen(function* () {
  const principal = yield* device;
  const input = yield* decode_request(C.Target, (yield* read_json_body).json);
  return encode_ok(C.Receipt, yield* revoke_device(principal.profile_id, input.id));
});

const profile_handler = Effect.gen(function* () {
  yield* device;
  const input = yield* decode_request(C.Lookup, (yield* read_json_body).json);
  return encode_ok(C.Profile, yield* load_profile(input.id));
});

const read_handler = Effect.gen(function* () {
  const principal = yield* device;
  const input = yield* decode_request(C.Target, (yield* read_json_body).json);
  return encode_ok(C.Packet, yield* read(principal.profile_id, input.id));
});

const write_handler = Effect.gen(function* () {
  const principal = yield* device;
  const input = yield* decode_request(C.Write, (yield* read_json_body).json);
  return encode_ok(C.Receipt, yield* write(principal.profile_id, input));
});

const transfer_handler = Effect.gen(function* () {
  const principal = yield* device;
  const input = yield* decode_request(C.Transfer, (yield* read_json_body).json);
  return encode_ok(C.Transferred, yield* transfer(principal.profile_id, input));
});

const deletion_handler = Effect.gen(function* () {
  const principal = yield* device;
  const input = yield* decode_request(C.Target, (yield* read_json_body).json);
  return encode_ok(C.Deletion, yield* deletion(principal.profile_id, input.id));
});

const remove_handler = Effect.gen(function* () {
  const principal = yield* device;
  const input = yield* decode_request(C.Remove, (yield* read_json_body).json);
  return encode_ok(C.Receipt, yield* remove_vault(principal.profile_id, input));
});

const exchange_handler = Effect.gen(function* () {
  const input = yield* decode_request(C.Exchange, (yield* read_json_body).json);
  return encode_ok(C.Lookup, yield* start(input, yield* client_ip));
});

const request_handler = Effect.gen(function* () {
  yield* device;
  const input = yield* decode_request(C.Lookup, (yield* read_json_body).json);
  return encode_ok(C.Exchange, yield* details(input.id));
});

const decide_handler = Effect.gen(function* () {
  const principal = yield* device;
  const input = yield* decode_request(C.Decision, (yield* read_json_body).json);
  return encode_ok(C.Lookup, yield* decide(principal.profile_id, input));
});

const waiting_handler = Effect.gen(function* () {
  yield* device;
  const input = yield* decode_request(C.Mailbox, (yield* read_json_body).json);
  return encode_ok(C.Waiting, yield* requests(input.recipient));
});

const release_handler = Effect.gen(function* () {
  const input = yield* decode_request(C.Claim, (yield* read_json_body).json);
  return encode_ok(C.Release, yield* release(input.credential, yield* client_ip));
});

const poll_handler = Effect.gen(function* () {
  const input = yield* decode_request(C.Poll, (yield* read_json_body).json);
  return encode_ok(C.Reply, yield* poll(input, yield* client_ip));
});

export const router = HttpRouter.empty
  .pipe(
    register_route(R.passwords_account, account_handler),
    register_route(R.passwords_enroll, enroll_handler),
    register_route(R.passwords_authorize, authorize_handler),
    register_route(R.passwords_approved, approved_handler),
    register_route(R.passwords_connect, connect_handler),
    register_route(R.passwords_phone, phone_handler),
    register_route(R.passwords_phone_setup, setup_handler),
    register_route(R.passwords_phone_progress, progress_handler),
    register_route(R.passwords_phone_answer, answer_handler),
    register_route(R.phone_sign_in, authentication_handler),
  )
  .pipe(
    register_route(R.passwords_status, status_handler),
    register_route(R.passwords_revoke, revoke_handler),
    register_route(R.passwords_profile, profile_handler),
    register_route(R.passwords_read, read_handler),
    register_route(R.passwords_write, write_handler),
    register_route(R.passwords_transfer, transfer_handler),
    register_route(R.passwords_remove, remove_handler),
    register_route(R.passwords_deletion, deletion_handler),
    register_route(R.passwords_exchange, exchange_handler),
    register_route(R.passwords_request, request_handler),
    register_route(R.passwords_decide, decide_handler),
    register_route(R.passwords_release, release_handler),
    register_route(R.passwords_waiting, waiting_handler),
    register_route(R.passwords_poll, poll_handler),
  );
