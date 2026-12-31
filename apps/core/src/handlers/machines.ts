import { Effect } from "effect";
import * as HttpRouter from "@effect/platform/HttpRouter";
import { register_route } from "../http/register.ts";
import * as C from "../contracts/v1.ts";
import { R } from "../contracts/registry.ts";
import * as Machines from "../services/machines.ts";
import { client_ip, decode_request, parse_json_text, proof_for_enrollment, proof_for_machine, read_json_body, require_json_content_type, session_for_mutation, session_of } from "../http/request.ts";
import { encode_ok } from "../http/response.ts";
import { CoreError, unauthorized } from "../errors.ts";

const enroll_start_handler = Effect.gen(function* () {
  const { json } = yield* read_json_body;
  const input = yield* decode_request(C.EnrollmentStartReq, json);
  const ip = yield* client_ip;
  const data = yield* Machines.start_enrollment({
    public_key_x: input.publicKey.x,
    label: input.label,
    timestamp: input.timestamp,
    proof: input.proof,
    ip });
  return encode_ok(C.EnrollmentStartResp, data, 201);
});
const enroll_claim_handler = Effect.gen(function* () {
  const s = yield* session_for_mutation;
  const { json } = yield* read_json_body;
  const input = yield* decode_request(C.EnrollmentClaimReq, json);
  const ip = yield* client_ip;
  const data = yield* Machines.claim_enrollment_with_code({
    code: input.code,
    account_id: s.account_id,
    email: s.email,
    ip });
  return encode_ok(C.EnrollmentClaimResp, data);
});
const enroll_confirm_handler = Effect.gen(function* () {
  const { subject_id, raw_body } = yield* proof_for_enrollment;
  yield* require_json_content_type;
  const parsed = yield* parse_json_text(raw_body);
  const input = yield* decode_request(C.EnrollmentConfirmReq, parsed);
  if (subject_id !== input.enrollmentId) return yield* Effect.fail(unauthorized("subject mismatch"));
  const data = yield* Machines.confirm_enrollment_with_key({
    enrollment_id: input.enrollmentId,
    account_id: input.accountId,
    confirmation: input.confirmation });
  return encode_ok(C.EnrollmentConfirmResp, data, 201);
});
const machine_list_handler = Effect.gen(function* () {
  const account_id = yield* session_of.pipe(
    Effect.map(({ principal }) => principal.account_id),
    Effect.orElse(() => proof_for_machine.pipe(Effect.map(({ principal }) => principal.account_id))),
  );
  const data = yield* Machines.list_machines(account_id);
  return encode_ok(C.MachineListResp, data);
});
const machine_endpoints_handler = Effect.gen(function* () {
  const { principal, raw_body } = yield* proof_for_machine;
  yield* require_json_content_type;
  const parsed = yield* parse_json_text(raw_body);
  const input = yield* decode_request(C.MachineEndpointsReq, parsed);
  const data = yield* Machines.publish_endpoints(principal.machine_id, input.endpoints);
  return encode_ok(C.MachineEndpointsResp, data);
});
const machine_ml_dsa_key_handler = Effect.gen(function* () {
  const { principal, public_key_x, raw_body } = yield* proof_for_machine;
  yield* require_json_content_type;
  const parsed = yield* parse_json_text(raw_body);
  const input = yield* decode_request(C.MachineMlDsaKeyReq, parsed);
  const data = yield* Machines.register_ml_dsa_key({
    machine_id: principal.machine_id,
    public_key_x,
    ml_dsa_key: input.mlDsaKey,
    proof: input.proof,
  });
  return encode_ok(C.MachineMlDsaKeyResp, data);
});
const machine_leave_handler = Effect.gen(function* () {
  const { principal } = yield* proof_for_machine;
  const data = yield* Machines.revoke_machine_by_id(principal.account_id, principal.machine_id);
  return encode_ok(R.machine_leave.response_schema, data);
});
const machine_rename_handler = Effect.gen(function* () {
  const s = yield* session_for_mutation;
  const params = yield* HttpRouter.RouteContext.pipe(Effect.map((ctx) => ctx.params));
  const { json } = yield* read_json_body;
  const input = yield* decode_request(C.MachineRenameReq, json);
  const data = yield* Machines.rename_machine_by_id(s.account_id, params["id"] ?? "", input.label);
  return encode_ok(C.MachineRenameResp, data);
});
const machine_revoke_handler = Effect.gen(function* () {
  const s = yield* session_for_mutation;
  const params = yield* HttpRouter.RouteContext.pipe(Effect.map((ctx) => ctx.params));
  const id = params["id"] ?? "";
  const data = yield* Machines.revoke_machine_by_id(s.account_id, id);
  return encode_ok(R.machine_revoke.response_schema, data);
});
const enroll_status_handler = Effect.gen(function* () {
  const { public_key_x, subject_id } = yield* proof_for_enrollment;
  const params = yield* HttpRouter.RouteContext.pipe(Effect.map((c) => c.params));
  const id = params["id"] ?? "";
  if (subject_id !== id) return yield* Effect.fail(unauthorized("subject mismatch"));
  if (!id) return yield* Effect.fail(new CoreError("bad_request", "missing id"));
  const data = yield* Machines.enrollment_status(id, public_key_x);
  return encode_ok(C.EnrollmentStatusResp, data);
});

export const router = HttpRouter.empty.pipe(
  register_route(
    R.enroll_start,
      enroll_start_handler,
  ),
  register_route(
    R.enroll_claim,
      enroll_claim_handler,
  ),
  register_route(
    R.enroll_confirm,
      enroll_confirm_handler,
  ),
  register_route(
    R.machine_list,
      machine_list_handler,
  ),
  register_route(
    R.machine_endpoints,
      machine_endpoints_handler,
  ),
  register_route(
    R.machine_ml_dsa_key,
      machine_ml_dsa_key_handler,
  ),
  register_route(
    R.machine_leave,
      machine_leave_handler,
  ),
  register_route(
    R.machine_rename,
      machine_rename_handler,
  ),
  register_route(
    R.machine_revoke,
      machine_revoke_handler,
  ),
  register_route(
    R.enroll_status,
      enroll_status_handler,
  ),
);
