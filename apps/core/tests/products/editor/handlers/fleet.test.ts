import { expect, it } from "vitest";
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
