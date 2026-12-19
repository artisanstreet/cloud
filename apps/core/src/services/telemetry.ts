import { Context, Data, Effect, Layer, Match } from "effect";
import * as HttpClient from "@effect/platform/HttpClient";
import * as HttpClientRequest from "@effect/platform/HttpClientRequest";
import type { TelemetryBatch, TelemetryBody, TelemetryEvent } from "../contracts/telemetry.ts";
import { unavailable, type CoreError } from "../errors.ts";
import { AppConfigTag } from "./deps.ts";
import { check_budget } from "./ratelimit.ts";

const POSTHOG_BATCH_URL = "https://eu.i.posthog.com/batch/";
const IP_WINDOW_SECONDS = 60;
const IP_MAX_BATCHES = 60;

type Properties = Readonly<Record<string, unknown>>;

export interface Capture {
  readonly event: string;
  readonly uuid: string;
  readonly distinct_id: string;
  readonly timestamp: string;
  readonly properties: Properties;
}

export interface CaptureBatch {
  readonly api_key: string;
  readonly batch: ReadonlyArray<Capture>;
}

export type DeliveryFailure = Data.TaggedEnum<{
  Transport: { readonly cause: unknown };
  Rejected: { readonly status: number };
}>;
export const DeliveryFailure = Data.taggedEnum<DeliveryFailure>();

export class TelemetryDeliveryError extends Data.TaggedError("TelemetryDeliveryError")<{
  readonly failure: DeliveryFailure;
}> {}

export interface TelemetrySink {
  readonly deliver: (batch: CaptureBatch) => Effect.Effect<void, TelemetryDeliveryError>;
}
export class TelemetrySinkTag extends Context.Tag("TelemetrySink")<TelemetrySinkTag, TelemetrySink>() {}

export const TelemetrySinkLive = Layer.effect(
  TelemetrySinkTag,
  Effect.map(
    HttpClient.HttpClient,
    (client): TelemetrySink => ({
      deliver: (batch) =>
        Effect.gen(function* () {
          const request = yield* HttpClientRequest.post(POSTHOG_BATCH_URL).pipe(HttpClientRequest.bodyJson(batch));
          const response = yield* client.execute(request);
          return response.status;
        }).pipe(
          Effect.scoped,
          Effect.mapError(
            (cause) => new TelemetryDeliveryError({ failure: DeliveryFailure.Transport({ cause }) }),
          ),
          Effect.filterOrFail(
            (status) => status >= 200 && status < 300,
            (status) => new TelemetryDeliveryError({ failure: DeliveryFailure.Rejected({ status }) }),
          ),
          Effect.asVoid,
        ),
    }),
  ),
);

const crash_frame = (filename: string, lineno: number) => ({
  filename,
  lineno,
  lang: "rust",
  in_app: true,
  synthetic: false,
  platform: "native",
  client_resolved: true,
});

const module_frame = (frame: { readonly module: string; readonly offset: string }) => ({
  function: `${frame.module}+${frame.offset}`,
  lang: "rust",
  in_app: /^artisan|^editor/i.test(frame.module),
  synthetic: false,
  platform: "native",
  client_resolved: true,
});

const exception = (crash: Extract<TelemetryBody, { readonly kind: "crashed" }>): Properties => {
  const [filename = crash.location, line = "0"] = crash.location.split(":");
  return {
    app_version: crash.version,
    app_commit: crash.commit,
    $exception_level: "fatal",
    $exception_fingerprint: `${filename}:${line}`,
    $exception_list: [
      {
        type: "Panic",
        value: crash.location,
        mechanism: { type: "panic", handled: false, synthetic: false },
        stacktrace: {
          type: "raw",
          frames: [...crash.frames.map(module_frame).reverse(), crash_frame(filename, Number(line))],
        },
      },
    ],
  };
};

const named = (body: TelemetryBody): readonly [string, Properties] =>
  Match.value(body).pipe(
    Match.discriminatorsExhaustive("kind")({
      opened: () => ["editor_opened", {}] as const,
      updated: ({ from }) => ["editor_updated", { from }] as const,
      setup_finished: () => ["setup_finished", {}] as const,
      run_started: ({ engine, model, effort, new_thread }) => ["run_started", { engine, model, effort, new_thread }] as const,
      run_finished: ({ engine, model, outcome, seconds, input_tokens, output_tokens }) =>
        ["run_finished", { engine, model, outcome, seconds, input_tokens, output_tokens }] as const,
      setting_switched: ({ setting, on }) => ["setting_switched", { setting, on }] as const,
      crashed: (crash) => ["$exception", exception(crash)] as const,
      unclean_exit: ({ version }) => ["editor_unclean_exit", { app_version: version }] as const,
    }),
  );

export const capture_of =
  (batch: TelemetryBatch) =>
  ({ id, at, event }: TelemetryEvent): Capture => {
    const [name, fields] = named(event);
    return {
      event: name,
      uuid: id,
      distinct_id: batch.install_id,
      timestamp: at,
      properties: {
        app_version: batch.version,
        $os: batch.os,
        arch: batch.arch,
        $process_person_profile: false,
        $geoip_disable: true,
        $ip: null,
        ...fields,
      },
    };
  };

const log_failure = (error: TelemetryDeliveryError) =>
  Effect.logWarning("telemetry delivery failed").pipe(
    Effect.annotateLogs(
      DeliveryFailure.$match(error.failure, {
        Transport: ({ cause }) => ({ reason: "transport", cause: cause instanceof Error ? cause.name : typeof cause }),
        Rejected: ({ status }) => ({ reason: "rejected", status }),
      }),
    ),
  );

export const forward = (batch: TelemetryBatch, ip: string | null) =>
  Effect.gen(function* () {
    const cfg = yield* AppConfigTag;
    const sink = yield* TelemetrySinkTag;
    const api_key = yield* Effect.fromNullable(cfg.posthog_project_token).pipe(
      Effect.mapError((): CoreError => unavailable("telemetry is not configured")),
    );
    yield* check_budget(`telemetry:ip:${ip ?? "unknown"}`, IP_WINDOW_SECONDS, IP_MAX_BATCHES, cfg.now());
    yield* sink.deliver({ api_key, batch: batch.events.map(capture_of(batch)) }).pipe(
      Effect.tapError(log_failure),
      Effect.mapError((cause) => unavailable("telemetry is unavailable", { cause })),
    );
    return { accepted: batch.events.length };
  });
