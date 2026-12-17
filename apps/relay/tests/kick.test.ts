import { describe, expect, it } from "vitest";
import worker from "../src/index.ts";
import type { RelayWorkerEnv } from "../src/machine-room.ts";

function make_env(relay_internal_token: string | undefined) {
  let stubs_called = 0;
  const MACHINE_ROOM = {
    idFromName(name: string) {
      return name as unknown as DurableObjectId;
    },
    get(_id: DurableObjectId) {
      return {
        async fetch(_input: RequestInfo | URL, _init?: RequestInit) {
          stubs_called += 1;
          return Response.json({ kicked: true });
        },
      } as unknown as DurableObjectStub;
    },
  } as unknown as DurableObjectNamespace;

  const env: RelayWorkerEnv = {
    MACHINE_ROOM,
    RELAY_INTERNAL_TOKEN: relay_internal_token,
  };
  return { env, get stubs_called() { return stubs_called; } };
}

const KICK_URL =
  "https://relay.editor.artisan.st/internal/kick/acct_01ARZ3NDEKTSV4RRFFQ69G5FAV/mch_01ARZ3NDEKTSV4RRFFQ69G5FAV";

describe("relay internal kick fail-closed auth", () => {
  it("returns 404 and does not call MachineRoom stub when RELAY_INTERNAL_TOKEN is unset or whitespace-only", async () => {
    for (const token of [undefined, "", "   \t\n  "]) {
      const harness = make_env(token);
      const res1 = await worker.fetch(new Request(KICK_URL, { method: "DELETE" }), harness.env);
      expect(res1.status).toBe(404);
      const res2 = await worker.fetch(
        new Request(KICK_URL, { method: "DELETE", headers: { "x-relay-internal-token": "" } }),
        harness.env,
      );
      expect(res2.status).toBe(404);
      expect(harness.stubs_called).toBe(0);
    }
  });

  it("returns 404 and does not call MachineRoom stub when x-relay-internal-token is missing or mismatched", async () => {
    const harness = make_env("expected-secret-token");
    const missing = await worker.fetch(new Request(KICK_URL, { method: "DELETE" }), harness.env);
    expect(missing.status).toBe(404);

    const wrong = await worker.fetch(
      new Request(KICK_URL, { method: "DELETE", headers: { "x-relay-internal-token": "wrong-token" } }),
      harness.env,
    );
    expect(wrong.status).toBe(404);
    expect(harness.stubs_called).toBe(0);
  });

  it("forwards kick to MachineRoom stub when x-relay-internal-token matches trimmed RELAY_INTERNAL_TOKEN", async () => {
    const harness = make_env("  expected-secret-token  ");
    const ok = await worker.fetch(
      new Request(KICK_URL, { method: "DELETE", headers: { "x-relay-internal-token": "expected-secret-token" } }),
      harness.env,
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ kicked: true });
    expect(harness.stubs_called).toBe(1);
  });
});
