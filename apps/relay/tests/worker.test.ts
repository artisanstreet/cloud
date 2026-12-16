import { describe, expect, it, vi } from "vitest";
import worker from "../src/index.ts";
import type { RelayWorkerEnv } from "../src/machine-room.ts";

const make_env = (overrides: Partial<RelayWorkerEnv> = {}) => {
  const idFromName = vi.fn((name: string) => ({ name }) as unknown as DurableObjectId);
  const stub_fetch = vi.fn(async () => Response.json({ forge_online: true, client_count: 2 }));
  const get = vi.fn(() => ({ fetch: stub_fetch }) as unknown as DurableObjectStub);
  const env: RelayWorkerEnv = {
    MACHINE_ROOM: { idFromName, get } as unknown as DurableObjectNamespace,
    RELAY_BROWSER_ORIGINS: "https://editor.example.invalid",
    ...overrides,
  };
  return { env, idFromName, get, stub_fetch };
};

describe("relay worker fetch", () => {
  it("returns 404 for unauthenticated GET /v1/presence/:account/:machine without instantiating MachineRoom", async () => {
    const { env, idFromName, get, stub_fetch } = make_env();
    const req = new Request(
      "https://relay.example.invalid/v1/presence/acct_inert_victim/mch_inert_workstation",
      { method: "GET" },
    );

    const res = await worker.fetch(req, env);

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not found" });
    expect(idFromName).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(stub_fetch).not.toHaveBeenCalled();
  });

  it("does not attach CORS headers or instantiate MachineRoom when /v1/presence includes an allowed Origin", async () => {
    const { env, idFromName, get } = make_env();
    const req = new Request(
      "https://relay.example.invalid/v1/presence/acct_inert_victim/mch_inert_workstation",
      {
        method: "GET",
        headers: { origin: "https://editor.example.invalid" },
      },
    );

    const res = await worker.fetch(req, env);

    expect(res.status).toBe(404);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    expect(idFromName).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });

  it("keeps GET /v1/health working", async () => {
    const { env, idFromName, get } = make_env();
    const req = new Request("https://relay.example.invalid/v1/health", { method: "GET" });

    const res = await worker.fetch(req, env);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, service: "artisan-relay", v: 2 });
    expect(idFromName).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });
});
