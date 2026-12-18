import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { DeliveryFailure, TelemetryDeliveryError, type CaptureBatch } from "../../src/services/telemetry.ts";
import { api, setup_rig } from "../helpers/http.ts";

const path = "/v1/telemetry";
const install_id = "3b241101-e2bb-4255-8caf-4136c566a962";
const at = "2026-12-18T12:00:00.000Z";
const event = (body: Record<string, unknown>, id = "9f8b1c7e-0a53-4c3d-9d35-0e2d5c1b7a10") => ({ id, at, event: body });
const batch = (...events: ReadonlyArray<unknown>) => ({
  install_id,
  version: "0.0.3",
  os: "windows",
  arch: "x86_64",
  events,
});

const recording_rig = async (vars: Record<string, string | undefined> = { POSTHOG_PROJECT_TOKEN: "phc_test" }) => {
  const delivered: Array<CaptureBatch> = [];
  const rig = await setup_rig({
    vars,
    telemetry_sink: { deliver: (sent) => Effect.sync(() => void delivered.push(sent)) },
  });
  return { rig, delivered };
};

describe("telemetry", () => {
  it("forwards events under the install id without creating a person or locating them", async () => {
    const { rig, delivered } = await recording_rig();
    const answer = await api(rig.app, "POST", path, {
      headers: { "x-forwarded-for": "203.0.113.9" },
      body: batch(
        event({
          kind: "run_finished",
          engine: "claude",
          model: "claude-opus-5-5",
          outcome: "failed",
          seconds: 12,
          input_tokens: 100,
          output_tokens: 20,
        }),
      ),
    });
    expect(answer.status).toBe(202);
    expect(answer.json).toEqual({ accepted: 1 });
    expect(delivered).toHaveLength(1);
    expect(delivered[0]?.api_key).toBe("phc_test");
    expect(delivered[0]?.batch[0]).toMatchObject({
      event: "run_finished",
      distinct_id: install_id,
      timestamp: at,
      properties: {
        engine: "claude",
        outcome: "failed",
        app_version: "0.0.3",
        $process_person_profile: false,
        $geoip_disable: true,
      },
    });
    expect(JSON.stringify(delivered)).not.toContain("203.0.113.9");
  });

  it("turns a crash into an exception grouped by its source line, innermost frame last", async () => {
    const { rig, delivered } = await recording_rig();
    await api(rig.app, "POST", path, {
      body: batch(
        event({
          kind: "crashed",
          location: "crates/editor-core/src/core/host.rs:42:9",
          version: "0.0.2",
          commit: "abcdef1",
          frames: [
            { module: "artisan-editor.exe", offset: "0x10" },
            { module: "ntdll.dll", offset: "0x20" },
          ],
        }),
      ),
    });
    const sent = delivered[0]?.batch[0];
    expect(sent?.event).toBe("$exception");
    expect(sent?.properties).toMatchObject({
      app_version: "0.0.2",
      $exception_fingerprint: "crates/editor-core/src/core/host.rs:42",
      $exception_list: [
        {
          stacktrace: {
            frames: [
              { function: "ntdll.dll+0x20", in_app: false },
              { function: "artisan-editor.exe+0x10", in_app: true },
              { filename: "crates/editor-core/src/core/host.rs", lineno: 42 },
            ],
          },
        },
      ],
    });
  });

  it.each([
    ["an unknown event", { kind: "prompt_typed" }],
    ["an undeclared field", { kind: "opened", prompt: "fix my code" }],
    ["a path as a model", { kind: "run_started", engine: "claude", model: "/home/me/model", new_thread: true }],
    ["a home folder as a crash location", { kind: "crashed", location: "C:\\Users\\me\\a.rs:1:1", version: "0.0.3", commit: "abcdef1", frames: [] }],
  ])("refuses %s and forwards nothing", async (_, body) => {
    const { rig, delivered } = await recording_rig();
    const answer = await api(rig.app, "POST", path, { body: batch(event({ kind: "opened" }), event(body)) });
    expect(answer.status).toBe(400);
    expect(delivered).toHaveLength(0);
  });

  it("asks the Editor to try again when PostHog refuses or is not configured", async () => {
    const refusing = await setup_rig({
      vars: { POSTHOG_PROJECT_TOKEN: "phc_test" },
      telemetry_sink: {
        deliver: () => Effect.fail(new TelemetryDeliveryError({ failure: DeliveryFailure.Rejected({ status: 500 }) })),
      },
    });
    const body = batch(event({ kind: "opened" }));
    expect((await api(refusing.app, "POST", path, { body })).status).toBe(503);
    const { rig } = await recording_rig({});
    expect((await api(rig.app, "POST", path, { body })).status).toBe(503);
  });

  it("limits how often one address can send", async () => {
    const { rig, delivered } = await recording_rig();
    rig.set_now(Date.parse(at));
    const send = () =>
      api(rig.app, "POST", path, {
        headers: { "x-forwarded-for": "203.0.113.9" },
        body: batch(event({ kind: "opened" })),
      });
    for (let sent = 0; sent < 60; sent += 1) expect((await send()).status).toBe(202);
    expect((await send()).status).toBe(429);
    expect(delivered).toHaveLength(60);
  });
});
