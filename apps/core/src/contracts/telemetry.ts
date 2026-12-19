import { Schema } from "effect";
import { Rfc3339 } from "./v1.ts";

const Uuid = Schema.String.pipe(
  Schema.pattern(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
);
const Version = Schema.String.pipe(Schema.pattern(/^\d{1,5}\.\d{1,5}\.\d{1,5}(-[a-z0-9.]{1,20})?$/));
const Commit = Schema.String.pipe(Schema.pattern(/^([0-9a-f]{7,40}|unknown)$/));
const Name = Schema.String.pipe(Schema.pattern(/^[a-z0-9][a-z0-9_.-]{0,63}$/));
const Count = Schema.Int.pipe(Schema.between(0, Number.MAX_SAFE_INTEGER));
const SourceLocation = Schema.String.pipe(Schema.pattern(/^[A-Za-z0-9_.+/-]{1,200}:\d{1,7}:\d{1,5}$/));
const ModuleName = Schema.String.pipe(Schema.pattern(/^[A-Za-z0-9_.+-]{1,80}$/));
const Offset = Schema.String.pipe(Schema.pattern(/^0x[0-9a-f]{1,16}$/));

const Engine = Schema.Literal("claude", "codex", "opencode", "antigravity");
const Outcome = Schema.Literal("done", "failed", "cancelled", "interrupted", "refused");

const Opened = Schema.Struct({ kind: Schema.Literal("opened") });
const Updated = Schema.Struct({ kind: Schema.Literal("updated"), from: Version });
const SetupFinished = Schema.Struct({ kind: Schema.Literal("setup_finished") });
const RunStarted = Schema.Struct({
  kind: Schema.Literal("run_started"),
  engine: Engine,
  model: Name,
  effort: Schema.optional(Name),
  new_thread: Schema.Boolean,
});
const RunFinished = Schema.Struct({
  kind: Schema.Literal("run_finished"),
  engine: Engine,
  model: Name,
  outcome: Outcome,
  seconds: Count,
  input_tokens: Count,
  output_tokens: Count,
});
const SettingSwitched = Schema.Struct({
  kind: Schema.Literal("setting_switched"),
  setting: Name,
  on: Schema.Boolean,
});
const Crashed = Schema.Struct({
  kind: Schema.Literal("crashed"),
  location: SourceLocation,
  version: Version,
  commit: Commit,
  frames: Schema.Array(Schema.Struct({ module: ModuleName, offset: Offset })).pipe(Schema.maxItems(128)),
});
const UncleanExit = Schema.Struct({ kind: Schema.Literal("unclean_exit"), version: Version });

export const TelemetryEvent = Schema.Struct({
  id: Uuid,
  at: Rfc3339,
  event: Schema.Union(
    Opened,
    Updated,
    SetupFinished,
    RunStarted,
    RunFinished,
    SettingSwitched,
    Crashed,
    UncleanExit,
  ),
});
export type TelemetryEvent = typeof TelemetryEvent.Type;
export type TelemetryBody = TelemetryEvent["event"];

export const TelemetryBatch = Schema.Struct({
  install_id: Uuid,
  version: Version,
  os: Schema.Literal("windows", "macos", "linux", "ios", "web"),
  arch: Schema.Literal("x86_64", "aarch64", "wasm32"),
  events: Schema.Array(TelemetryEvent).pipe(Schema.minItems(1), Schema.maxItems(100)),
});
export type TelemetryBatch = typeof TelemetryBatch.Type;

export const TelemetryReceipt = Schema.Struct({ accepted: Schema.Number });
