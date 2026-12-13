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
  load_account,
  load_profile,
  register_identity,
  revoke_device,
  status,
} from "./devices.ts";
import { read, write, remove_vault } from "./vaults.ts";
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

export const router = HttpRouter.empty.pipe(
  register_route(R.passwords_account, account_handler),
  register_route(R.passwords_enroll, enroll_handler),
  register_route(R.passwords_authorize, authorize_handler),
  register_route(R.passwords_approved, approved_handler),
  register_route(R.passwords_connect, connect_handler),
  register_route(R.passwords_status, status_handler),
  register_route(R.passwords_revoke, revoke_handler),
  register_route(R.passwords_profile, profile_handler),
  register_route(R.passwords_read, read_handler),
  register_route(R.passwords_write, write_handler),
  register_route(R.passwords_remove, remove_handler),
  register_route(R.passwords_exchange, exchange_handler),
  register_route(R.passwords_request, request_handler),
  register_route(R.passwords_decide, decide_handler),
  register_route(R.passwords_release, release_handler),
  register_route(R.passwords_waiting, waiting_handler),
  register_route(R.passwords_poll, poll_handler),
);
