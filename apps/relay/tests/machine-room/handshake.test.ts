import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ed25519 } from "@noble/curves/ed25519.js";
import { base64urlnopad } from "@scure/base";
import { MachineRoom, type RelayWorkerEnv } from "../../src/machine-room.ts";
import { pop_message } from "../../src/crypto.ts";
import {
  CLOSE_AUTH,
  HANDSHAKE_TIMEOUT_MS,
  MAX_CLIENTS,
  MAX_PENDING_HANDSHAKES,
} from "../../src/protocol.ts";

class FakeWebSocket {
  readyState = 1;
  attachment: unknown = null;
  readonly sent: Array<string | ArrayBuffer | Uint8Array> = [];
  close_code: number | null = null;
  close_reason: string | null = null;

  serializeAttachment(value: unknown): void {
    this.attachment = structuredClone(value);
  }

  deserializeAttachment(): unknown {
    return this.attachment === null ? null : structuredClone(this.attachment);
  }

  send(data: string | ArrayBuffer | Uint8Array): void {
    if (this.readyState !== 1) throw new Error("socket not open");
    this.sent.push(data);
  }

  close(code = 1000, reason = ""): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.close_code = code;
    this.close_reason = reason;
  }
}

class FakeWebSocketPair {
  0: FakeWebSocket;
  1: FakeWebSocket;
  constructor() {
    this[0] = new FakeWebSocket();
    this[1] = new FakeWebSocket();
  }
}

class FakeWebSocketRequestResponsePair {
  readonly request: string;
  readonly response: string;
  constructor(request: string, response: string) {
    this.request = request;
    this.response = response;
  }
}

interface FakeStorage {
  alarm_at: number | null;
  set_alarm_calls: number[];
  getAlarm(): Promise<number | null>;
  setAlarm(scheduledTime: number | Date): Promise<void>;
}

const make_fake_state = () => {
  const sockets: FakeWebSocket[] = [];
  const storage: FakeStorage = {
    alarm_at: null,
    set_alarm_calls: [],
    async getAlarm() {
      return this.alarm_at;
    },
    async setAlarm(scheduledTime: number | Date) {
      const ts = scheduledTime instanceof Date ? scheduledTime.getTime() : scheduledTime;
      this.alarm_at = ts;
      this.set_alarm_calls.push(ts);
    },
  };

  const state = {
    storage,
    setWebSocketAutoResponse: vi.fn(),
    acceptWebSocket(ws: FakeWebSocket) {
      sockets.push(ws);
    },
    getWebSockets() {
      return sockets.filter((ws) => ws.readyState !== 3);
    },
    all_sockets() {
      return sockets;
    },
    waitUntil: vi.fn(),
  };

  return state;
};

const make_upgrade_request = (account = "acct_test", machine = "mch_test") =>
  new Request(`https://room.internal/ws?account=${account}&machine=${machine}`, {
    headers: { upgrade: "websocket" },
  });

const make_keypair = () => {
  const priv = ed25519.utils.randomSecretKey();
  const pub = ed25519.getPublicKey(priv);
  return {
    priv,
    pub_b64u: base64urlnopad.encode(pub),
  };
};

const make_admit_fetcher = (
  keys: Map<string, { readonly role: "client" | "forge"; readonly pub_b64u: string }>,
) => ({
  async fetch(_input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      ticket: string;
      accountId: string;
      machineId: string;
    };
    const entry = keys.get(body.ticket);
    if (!entry) {
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }
    return Response.json({
      account_id: body.accountId,
      machine_id: body.machineId,
      role: entry.role,
      cnf_pub_x: entry.pub_b64u,
      quota_remaining_bytes: 1024 * 1024,
    });
  },
});

const authenticate_socket = async (
  room: MachineRoom,
  ws: FakeWebSocket,
  ticket: string,
  priv: Uint8Array,
  account = "acct_test",
  machine = "mch_test",
): Promise<void> => {
  await room.webSocketMessage(
    ws as unknown as WebSocket,
    JSON.stringify({ v: 1, ticket }),
  );
  const challenge_raw = ws.sent.at(-1);
  expect(typeof challenge_raw).toBe("string");
  const challenge = JSON.parse(String(challenge_raw)) as {
    v: number;
    t: string;
    nonce: string;
    timeout_ms: number;
  };
  expect(challenge.t).toBe("challenge");
  expect(challenge.timeout_ms).toBe(HANDSHAKE_TIMEOUT_MS);
  const sig = base64urlnopad.encode(
    ed25519.sign(pop_message(account, machine, challenge.nonce), priv),
  );
  await room.webSocketMessage(
    ws as unknown as WebSocket,
    JSON.stringify({ v: 1, t: "authenticate", sig }),
  );
};

describe("MachineRoom handshake bounds and expiry", () => {
  const original_response = globalThis.Response;
  const original_ws_pair = (globalThis as Record<string, unknown>).WebSocketPair;
  const original_ws_rr_pair = (globalThis as Record<string, unknown>).WebSocketRequestResponsePair;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    (globalThis as Record<string, unknown>).WebSocketPair = FakeWebSocketPair;
    (globalThis as Record<string, unknown>).WebSocketRequestResponsePair = FakeWebSocketRequestResponsePair;

    // Node's undici Response rejects status 101; wrap it so Durable Object 101 upgrades work in unit tests.
    class WorkerResponse extends original_response {
      override readonly webSocket: WebSocket | null;
      private readonly override_status?: number;
      constructor(body?: BodyInit | null, init?: ResponseInit & { webSocket?: WebSocket | null }) {
        if (init?.status === 101) {
          super(null, { ...init, status: 200 });
          this.override_status = 101;
          this.webSocket = init.webSocket ?? null;
        } else {
          super(body, init);
          this.webSocket = null;
        }
      }
      override get status(): number {
        return this.override_status ?? super.status;
      }
    }
    globalThis.Response = WorkerResponse as unknown as typeof Response;
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.Response = original_response;
    (globalThis as Record<string, unknown>).WebSocketPair = original_ws_pair;
    (globalThis as Record<string, unknown>).WebSocketRequestResponsePair = original_ws_rr_pair;
  });

  it("expires idle hello sockets via alarm() and reschedules for later pending sockets", async () => {
    const state = make_fake_state();
    const room = new MachineRoom(
      state as unknown as DurableObjectState,
      { MACHINE_ROOM: {} as DurableObjectNamespace } as RelayWorkerEnv,
    );

    const res1 = await room.fetch(make_upgrade_request());
    expect(res1.status).toBe(101);
    const ws1 = state.all_sockets()[0]!;
    const deadline1 = Date.now() + HANDSHAKE_TIMEOUT_MS;
    expect(state.storage.alarm_at).toBe(deadline1);

    vi.advanceTimersByTime(5_000);
    const res2 = await room.fetch(make_upgrade_request());
    expect(res2.status).toBe(101);
    const ws2 = state.all_sockets()[1]!;
    const deadline2 = Date.now() + HANDSHAKE_TIMEOUT_MS;
    // Earlier alarm must not be pushed back by a later pending socket.
    expect(state.storage.alarm_at).toBe(deadline1);

    // Advance to ws1's deadline: alarm() closes ws1 and reschedules for ws2.
    vi.advanceTimersByTime(HANDSHAKE_TIMEOUT_MS - 5_000);
    state.storage.alarm_at = null;
    await room.alarm();
    expect(ws1.readyState).toBe(3);
    expect(ws1.close_code).toBe(CLOSE_AUTH);
    expect(ws2.readyState).toBe(1);
    expect(state.storage.alarm_at).toBe(deadline2);

    // Advance to ws2's deadline: alarm() closes ws2 and does not reschedule.
    vi.advanceTimersByTime(5_000);
    state.storage.alarm_at = null;
    await room.alarm();
    expect(ws2.readyState).toBe(3);
    expect(ws2.close_code).toBe(CLOSE_AUTH);
    expect(state.storage.alarm_at).toBeNull();
  });

  it("rejects expired challenge responses in handle_control and expires challenge sockets in alarm()", async () => {
    const kp = make_keypair();
    const tickets = new Map([["ticket-client-01", { role: "client" as const, pub_b64u: kp.pub_b64u }]]);
    const state = make_fake_state();
    const room = new MachineRoom(
      state as unknown as DurableObjectState,
      {
        MACHINE_ROOM: {} as DurableObjectNamespace,
        CORE: make_admit_fetcher(tickets),
      },
    );

    await room.fetch(make_upgrade_request());
    const ws = state.all_sockets()[0]!;
    await room.webSocketMessage(
      ws as unknown as WebSocket,
      JSON.stringify({ v: 1, ticket: "ticket-client-01" }),
    );
    const challenge = JSON.parse(String(ws.sent.at(-1))) as { nonce: string };

    // Expire the challenge window before the client replies.
    vi.advanceTimersByTime(HANDSHAKE_TIMEOUT_MS);
    const sig = base64urlnopad.encode(
      ed25519.sign(pop_message("acct_test", "mch_test", challenge.nonce), kp.priv),
    );
    await room.webSocketMessage(
      ws as unknown as WebSocket,
      JSON.stringify({ v: 1, t: "authenticate", sig }),
    );
    expect(ws.readyState).toBe(3);
    expect(ws.close_code).toBe(CLOSE_AUTH);
    expect(ws.close_reason).toBe("handshake-timeout");

    // Second socket enters challenge and expires via alarm().
    await room.fetch(make_upgrade_request());
    const ws2 = state.all_sockets()[1]!;
    await room.webSocketMessage(
      ws2 as unknown as WebSocket,
      JSON.stringify({ v: 1, ticket: "ticket-client-01" }),
    );
    vi.advanceTimersByTime(HANDSHAKE_TIMEOUT_MS);
    await room.alarm();
    expect(ws2.readyState).toBe(3);
    expect(ws2.close_code).toBe(CLOSE_AUTH);
  });

  it("bounds pending unauthenticated sockets separately from authenticated capacity", async () => {
    const tickets = new Map<string, { readonly role: "client" | "forge"; readonly pub_b64u: string }>();
    const keypairs: Array<{ ticket: string; priv: Uint8Array }> = [];
    for (let i = 0; i < MAX_CLIENTS + 1; i++) {
      const kp = make_keypair();
      const ticket = `ticket-auth-${String(i).padStart(3, "0")}`;
      tickets.set(ticket, { role: i === 0 ? "forge" : "client", pub_b64u: kp.pub_b64u });
      keypairs.push({ ticket, priv: kp.priv });
    }

    const state = make_fake_state();
    const room = new MachineRoom(
      state as unknown as DurableObjectState,
      {
        MACHINE_ROOM: {} as DurableObjectNamespace,
        CORE: make_admit_fetcher(tickets),
      },
    );

    // Flood 65 idle unauthenticated connections: none should return 503, and open pending stays capped.
    for (let i = 0; i < MAX_CLIENTS + 1; i++) {
      vi.advanceTimersByTime(10);
      const res = await room.fetch(make_upgrade_request());
      expect(res.status).toBe(101);
      expect(state.getWebSockets().length).toBeLessThanOrEqual(MAX_PENDING_HANDSHAKES);
    }

    // Oldest pending sockets were evicted with CLOSE_AUTH.
    const oldest = state.all_sockets()[0]!;
    expect(oldest.readyState).toBe(3);
    expect(oldest.close_code).toBe(CLOSE_AUTH);

    // Legitimate clients + Forge can still fill all MAX_CLIENTS + 1 authenticated slots.
    for (const { ticket, priv } of keypairs) {
      const res = await room.fetch(make_upgrade_request());
      expect(res.status).toBe(101);
      const ws = state.all_sockets().at(-1)!;
      await authenticate_socket(room, ws, ticket, priv);
      const att = ws.attachment as { phase: string; handshake_deadline_ms?: number };
      expect(att.phase).toBe("ready");
      expect(att.handshake_deadline_ms).toBeUndefined();
    }

    // Once MAX_CLIENTS + 1 authenticated sockets are active, the next upgrade is rejected with 503.
    const full_res = await room.fetch(make_upgrade_request());
    expect(full_res.status).toBe(503);
    expect(await full_res.json()).toEqual({ error: "room full" });

    // Running alarm() expires remaining pending sockets while leaving all authenticated sockets open.
    vi.advanceTimersByTime(HANDSHAKE_TIMEOUT_MS);
    state.storage.alarm_at = null;
    await room.alarm();
    expect(state.getWebSockets().length).toBe(MAX_CLIENTS + 1);
    expect(state.storage.alarm_at).toBeNull();
  });

  it("handles alarm() cleanly when all pending sockets already closed or became ready", async () => {
    const kp = make_keypair();
    const tickets = new Map([["ticket-ready-01", { role: "forge" as const, pub_b64u: kp.pub_b64u }]]);
    const state = make_fake_state();
    const room = new MachineRoom(
      state as unknown as DurableObjectState,
      {
        MACHINE_ROOM: {} as DurableObjectNamespace,
        CORE: make_admit_fetcher(tickets),
      },
    );

    await room.fetch(make_upgrade_request());
    const ws = state.all_sockets()[0]!;
    await authenticate_socket(room, ws, "ticket-ready-01", kp.priv);

    vi.advanceTimersByTime(HANDSHAKE_TIMEOUT_MS);
    state.storage.alarm_at = null;
    await room.alarm();
    expect(ws.readyState).toBe(1);
    expect(state.storage.alarm_at).toBeNull();
  });

  it("does not disrupt an authenticated forge when an unauthenticated challenge forge socket closes", async () => {
    const forge_kp = make_keypair();
    const client_kp = make_keypair();
    const tickets = new Map([
      ["ticket-forge-01", { role: "forge" as const, pub_b64u: forge_kp.pub_b64u }],
      ["ticket-client-01", { role: "client" as const, pub_b64u: client_kp.pub_b64u }],
    ]);
    const state = make_fake_state();
    const room = new MachineRoom(
      state as unknown as DurableObjectState,
      {
        MACHINE_ROOM: {} as DurableObjectNamespace,
        CORE: make_admit_fetcher(tickets),
      },
    );

    // Authenticate a Forge and a client.
    await room.fetch(make_upgrade_request());
    const ready_forge = state.all_sockets()[0]!;
    await authenticate_socket(room, ready_forge, "ticket-forge-01", forge_kp.priv);

    await room.fetch(make_upgrade_request());
    const ready_client = state.all_sockets()[1]!;
    await authenticate_socket(room, ready_client, "ticket-client-01", client_kp.priv);
    const client_messages_before = ready_client.sent.length;

    // A second Forge enters challenge phase, then times out and closes without authenticating.
    await room.fetch(make_upgrade_request());
    const pending_forge = state.all_sockets()[2]!;
    await room.webSocketMessage(
      pending_forge as unknown as WebSocket,
      JSON.stringify({ v: 1, ticket: "ticket-forge-01" }),
    );
    vi.advanceTimersByTime(HANDSHAKE_TIMEOUT_MS);
    await room.alarm();
    await room.webSocketClose(pending_forge as unknown as WebSocket);

    expect(pending_forge.readyState).toBe(3);
    expect(ready_forge.readyState).toBe(1);
    // Client must NOT have received a spurious presence: { forge_online: false } broadcast.
    expect(ready_client.sent.length).toBe(client_messages_before);
  });
});
