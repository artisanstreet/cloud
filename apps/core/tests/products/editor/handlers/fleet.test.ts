import { expect, it, vi } from "vitest";
import { api, enroll_machine, machine_headers, setup_rig, signup } from "../../../helpers/http.ts";

it("keeps the first setup, merges later changes and isolates enrolled computers by account", async () => {
  const rig = await setup_rig();
  const first = await signup(rig, "first@example.com");
  const other = await signup(rig, "other@example.com");
  const path = "/v1/config/fleet";
  const headers = { cookie: first.cookie, origin: "http://localhost" };
  const update = (initialize: boolean, preferences: Record<string, string>) =>
    api(rig.app, "POST", path, { headers, body: { initialize, preferences } });
  const workspace = {
    codex_enabled: "true",
    onboarding_complete: "true",
    voice_enabled: "true",
    speech_model: '"whisper-large-v3-turbo"',
    telemetry: "false",
  };
  expect((await update(true, workspace)).status).toBe(200);
  await update(true, { codex_enabled: "false" });
  await update(false, { theme: '"light"' });
  await update(false, { theme: '"light"' });
  const { machine_id, keys } = await enroll_machine(rig, headers, "workstation");
  const state = await api(rig.app, "GET", path, { headers: await machine_headers(machine_id, keys, "GET", path, "") });
  expect(state.json).toEqual({ revision: 2, preferences: { ...workspace, theme: '"light"' } });
  expect((await api(rig.app, "GET", path, { headers: { cookie: other.cookie } })).json).toEqual({ revision: 0, preferences: {} });
  expect((await update(false, { microphone: "Studio" })).status).toBe(400);
  expect((await update(false, { zoom: "150" })).status).toBe(400);
  expect((await update(false, { onboarding_complete: "false" })).status).toBe(400);
  expect((await update(false, { api_key: "secret" })).status).toBe(400);
});

it("stores every setting the Editor shares across computers and returns it to the others", async () => {
  const rig = await setup_rig();
  const { cookie } = await signup(rig, "shared@example.com");
  const path = "/v1/config/fleet";
  const headers = { cookie, origin: "http://localhost" };
  const shared = {
    claude_enabled: "true",
    codex_enabled: "true",
    opencode_enabled: "false",
    antigravity_enabled: "false",
    claude_code_mode: "false",
    codex_code_mode: "false",
    codex_background_compaction: "false",
    opencode_code_mode: "true",
    hide_bad_model_options: "true",
    model_customizations: '{"version":1,"rules":[]}',
    suggestions: "true",
    you_should_know: "true",
    summary_titles: "true",
    continue_after_restart: "true",
    retry_when_overloaded: "true",
    continue_after_usage_limit: "true",
    curated_models: "null",
    show_all_models: "false",
    notifications: "true",
    remote_desktops: '{"keyboard":"Familiar","limit":"Ten","actual":true}',
    cache_warnings: "true",
    lower_refresh_rate: "false",
    theme: '"system"',
    voice_enabled: "true",
    speech_model: '"whisper-large-v3-turbo"',
    share_usage: "true",
    share_crashes: "false",
    speech_language: '"auto"',
    artisan_system_prompt: '""',
    dark_mode: "true",
    browser: '"system"',
    font_set: '"artisan"',
    streaming_mode: '"smooth"',
    displayed_artwork: '"none"',
    graphics_vsync: "true",
    reduced_motion: "false",
    high_contrast: "false",
    skill_states: '{"review":true}',
    mcp_endpoints: '{"issues":null}',
    default_engine_config: '{"engine":"codex"}',
    global_prompt: '"Run the tests."',
    model_engine_configs: "{}",
    harness_engine_configs: "{}",
    model_groups: '{"codex":{"Older":false}}',
    onboarding_complete: "true",
  };
  for (const [key, value] of Object.entries(shared)) {
    const saved = await api(rig.app, "POST", path, { headers, body: { initialize: false, preferences: { [key]: value } } });
    expect(saved.status, key).toBe(200);
  }
  const { machine_id, keys } = await enroll_machine(rig, headers, "laptop");
  const read = await api(rig.app, "GET", path, { headers: await machine_headers(machine_id, keys, "GET", path, "") });
  expect((read.json as { preferences: unknown }).preferences).toEqual(shared);
});

it("only records a valid Editor release from an opted-in session and respects revocation", async () => {
  const rig = await setup_rig();
  const { cookie } = await signup(rig, "release@example.com");
  const path = "/v1/config/fleet";
  const headers = { cookie, origin: "http://localhost" };
  const consent = (telemetry: "true" | "false") =>
    api(rig.app, "POST", path, { headers, body: { initialize: false, preferences: { telemetry } } });
  const read = (release: string) => api(rig.app, "GET", path, { headers: { cookie, "x-artisan-editor": release } });
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const reports = () => log.mock.calls.filter((args) => args.join(" ").includes("Editor release"));
  await read("1.2.3 windows");
  expect(reports()).toHaveLength(0);
  await consent("true");
  await read("1.2.3 windows extra");
  const { machine_id, keys } = await enroll_machine(rig, headers, "workstation");
  const signed = await machine_headers(machine_id, keys, "GET", path, "");
  await api(rig.app, "GET", path, { headers: { ...signed, "x-artisan-editor": "1.2.3 windows" } });
  expect(reports()).toHaveLength(0);
  await read("1.2.3 windows");
  expect(reports()).toHaveLength(1);
  expect(reports().flat().join(" ")).toContain("1.2.3 windows");
  await consent("false");
  await read("1.2.3 windows");
  expect(reports()).toHaveLength(1);
  log.mockRestore();
});
