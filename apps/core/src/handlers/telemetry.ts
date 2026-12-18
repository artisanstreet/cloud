import { Effect } from "effect";
import * as HttpRouter from "@effect/platform/HttpRouter";
import { R } from "../contracts/registry.ts";
import * as T from "../contracts/telemetry.ts";
import { register_route } from "../http/register.ts";
import { client_ip, decode_request, read_json_body } from "../http/request.ts";
import { encode_ok } from "../http/response.ts";
import * as Telemetry from "../services/telemetry.ts";

const telemetry_handler = Effect.gen(function* () {
  const { json } = yield* read_json_body;
  const batch = yield* decode_request(T.TelemetryBatch, json);
  const receipt = yield* Telemetry.forward(batch, yield* client_ip);
  return encode_ok(T.TelemetryReceipt, receipt, 202);
});

export const router = HttpRouter.empty.pipe(register_route(R.telemetry, telemetry_handler));
