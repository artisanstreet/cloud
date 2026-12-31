import { Effect, Option } from "effect";
import * as HttpRouter from "@effect/platform/HttpRouter";
import * as HttpServerRequest from "@effect/platform/HttpServerRequest";
import * as Headers from "@effect/platform/Headers";
import { register_route } from "../http/register.ts";
import * as C from "../contracts/v1.ts";
import { R } from "../contracts/registry.ts";
import * as Relay from "../services/relay.ts";
import { janitor } from "../services/janitor.ts";
import { assign_subscription } from "../services/subscriptions.ts";
import { AppConfigTag } from "../services/deps.ts";
import {
  decode_request,
  parse_json_text,
  proof_for_machine,
  read_json_body,
  require_json_content_type,
  session_for_mutation,
  session_of,
} from "../http/request.ts";
import { encode_ok } from "../http/response.ts";
import { CoreError, not_found } from "../errors.ts";
import { constant_time_equal } from "../crypto.ts";

const get_header = (req: HttpServerRequest.HttpServerRequest, name: string): string | undefined => {
  const v = Headers.get(req.headers, name);
  return Option.isSome(v) ? v.value : undefined;
};

const require_relay_internal = Effect.gen(function* () {
  const req = yield* HttpServerRequest.HttpServerRequest;
  const cfg = yield* AppConfigTag;
  const expected = (cfg.relay_internal_token ?? "").trim();
  const actual = get_header(req, "x-relay-internal-token") ?? "";
  if (!expected || !constant_time_equal(actual, expected)) {
    return yield* Effect.fail(not_found("not found"));
  }
});

const relay_ticket_handler = Effect.gen(function* () {
  const req = yield* HttpServerRequest.HttpServerRequest;
  if ((get_header(req, "x-ast-machine") ?? "").trim()) {
    const { principal, public_key_x, raw_body } = yield* proof_for_machine;
    yield* require_json_content_type;
    const parsed = yield* parse_json_text(raw_body);
    const input = yield* decode_request(C.RelayTicketReq, parsed);
    if (input.machineId === undefined || input.machineId === principal.machine_id) {
      const serving = yield* Relay.issue_relay_ticket({
        account_id: principal.account_id,
        machine_id: principal.machine_id,
        role: "forge",
        cnf_pub_x: public_key_x,
        cnf_ml_dsa_hash: "",
      });
      return encode_ok(C.RelayTicketResp, serving);
    }
    if (!input.cnfPubX) {
      return yield* Effect.fail(new CoreError("bad_request", "cnfPubX is required to dial another machine"));
    }
    const dialing = yield* Relay.issue_relay_ticket({
      account_id: principal.account_id,
      machine_id: input.machineId,
      role: "client",
      cnf_pub_x: input.cnfPubX,
      cnf_ml_dsa_hash: input.cnfMlDsaHash ?? "",
    });
    return encode_ok(C.RelayTicketResp, dialing);
  }
  const s = yield* session_for_mutation;
  const { json } = yield* read_json_body;
  const input = yield* decode_request(C.RelayTicketReq, json);
  if (!input.machineId) return yield* Effect.fail(new CoreError("bad_request", "machineId is required"));
  if (!input.cnfPubX) return yield* Effect.fail(new CoreError("bad_request", "cnfPubX is required"));
  const issued = yield* Relay.issue_relay_ticket({
    account_id: s.account_id,
    machine_id: input.machineId,
    role: "client",
    cnf_pub_x: input.cnfPubX,
      cnf_ml_dsa_hash: input.cnfMlDsaHash ?? "",
  });
  return encode_ok(C.RelayTicketResp, issued);
});

const relay_peer_handler = Effect.gen(function* () {
  const { principal, raw_body } = yield* proof_for_machine;
  yield* require_json_content_type;
  const parsed = yield* parse_json_text(raw_body);
  const input = yield* decode_request(C.RelayPeerReq, parsed);
  const peer = yield* Relay.verify_relay_peer({
    account_id: principal.account_id,
    machine_id: principal.machine_id,
    cnf_pub_x: input.cnfPubX,
      cnf_ml_dsa_hash: input.cnfMlDsaHash ?? "",
    direct_ticket_hash: input.directTicketHash,
  });
  return encode_ok(C.RelayPeerResp, peer);
});

const relay_quota_handler = Effect.gen(function* () {
  const { principal: s } = yield* session_of;
  const quota = yield* Relay.quota_for_account(s.account_id);
  return encode_ok(C.RelayQuotaResp, quota);
});

const relay_admit_handler = Effect.gen(function* () {
  yield* require_relay_internal;
  const { json } = yield* read_json_body;
  const input = yield* decode_request(C.RelayAdmitReq, json);
  const admitted = yield* Relay.admit_relay_ticket({
    ticket: input.ticket,
    account_id: input.accountId,
    machine_id: input.machineId,
  });
  return encode_ok(C.RelayAdmitResp, admitted);
});

const relay_usage_handler = Effect.gen(function* () {
  yield* require_relay_internal;
  const { json } = yield* read_json_body;
  const input = yield* decode_request(C.RelayUsageReq, json);
  const updated = yield* Relay.record_relay_usage({
    account_id: input.accountId,
    delta_bytes: input.deltaBytes,
  });
  return encode_ok(C.RelayQuotaResp, updated);
});

const require_admin = Effect.gen(function* () {
  const req = yield* HttpServerRequest.HttpServerRequest;
  const cfg = yield* AppConfigTag;
  if (!cfg.admin_token || !constant_time_equal(get_header(req, "x-admin-token") ?? "", cfg.admin_token)) {
    return yield* Effect.fail(not_found("not found"));
  }
  return cfg;
});

const plan_assign_handler = Effect.gen(function* () {
  yield* require_admin;
  const { json } = yield* read_json_body;
  const input = yield* decode_request(C.PlanAssignReq, json);
  return encode_ok(C.PlanAssignResp, yield* assign_subscription(input));
});

const janitor_run_handler = Effect.gen(function* () {
  const cfg = yield* require_admin;
  const data = yield* janitor(cfg.now());
  return encode_ok(R.janitor_run.response_schema, data);
});

export const router = HttpRouter.empty.pipe(
  register_route(R.relay_ticket, relay_ticket_handler),
  register_route(R.relay_peer, relay_peer_handler),
  register_route(R.relay_quota, relay_quota_handler),
  register_route(R.relay_admit, relay_admit_handler),
  register_route(R.relay_usage, relay_usage_handler),
  register_route(R.janitor_run, janitor_run_handler),
  register_route(R.plan_assign, plan_assign_handler),
);
