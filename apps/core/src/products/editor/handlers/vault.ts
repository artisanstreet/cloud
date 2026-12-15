import { Effect } from "effect";
import * as HttpRouter from "@effect/platform/HttpRouter";
import { register_route } from "../../../http/register.ts";
import { R } from "../../../contracts/registry.ts";
import { Receipt } from "../../../contracts/passwords.ts";
import * as C from "../../../contracts/editor/vault.ts";
import {
  decode_request, parse_json_text, proof_for_machine, read_json_body, require_json_content_type,
} from "../../../http/request.ts";
import { encode_ok } from "../../../http/response.ts";
import { device } from "../../passwords/devices.ts";
import { Actor, open, set_access, set_recovery, sync, write } from "../vault.ts";

const machine_input = Effect.gen(function* () {
  yield* require_json_content_type;
  const { principal, raw_body } = yield* proof_for_machine;
  return { principal, json: yield* parse_json_text(raw_body) };
});

const sync_handler = Effect.gen(function* () {
  const { principal, json } = yield* machine_input;
  const input = yield* decode_request(C.Request, json);
  return encode_ok(C.Sync, yield* sync(principal, input));
});

const recovery_handler = Effect.gen(function* () {
  const { principal, json } = yield* machine_input;
  const input = yield* decode_request(C.Recovery, json);
  return encode_ok(Receipt, yield* set_recovery(principal, input));
});

const write_handler = Effect.gen(function* () {
  const { principal, json } = yield* machine_input;
  const input = yield* decode_request(C.Packet, json);
  return encode_ok(Receipt, yield* write(Actor.Machine(principal), input));
});

const passwords_handler = Effect.gen(function* () {
  const active = yield* device;
  const input = yield* decode_request(C.OwnerRequest, (yield* read_json_body).json);
  return encode_ok(C.OwnerSync, yield* open(active, input));
});

const passwords_write = Effect.gen(function* () {
  const actor = Actor.Passwords(yield* device);
  const input = yield* decode_request(C.Packet, (yield* read_json_body).json);
  return encode_ok(Receipt, yield* write(actor, input));
});

const passwords_access = Effect.gen(function* () {
  const active = yield* device;
  const input = yield* decode_request(C.Access, (yield* read_json_body).json);
  return encode_ok(Receipt, yield* set_access(active, input));
});

export const router = HttpRouter.empty.pipe(
  register_route(R.editor_vault_sync, sync_handler),
  register_route(R.editor_vault_write, write_handler),
  register_route(R.editor_vault_recovery, recovery_handler),
  register_route(R.passwords_editor, passwords_handler),
  register_route(R.passwords_editor_write, passwords_write),
  register_route(R.passwords_editor_access, passwords_access),
);
