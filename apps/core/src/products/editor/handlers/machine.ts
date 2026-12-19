import { Effect } from "effect";
import { parse_json_text, proof_for_machine, require_json_content_type } from "../../../http/request.ts";

export const machine_request = Effect.gen(function* () {
  yield* require_json_content_type;
  const { principal, raw_body } = yield* proof_for_machine;
  return { principal, json: yield* parse_json_text(raw_body) };
});
