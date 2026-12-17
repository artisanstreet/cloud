import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Effect } from "effect";
import { ed25519 } from "@noble/curves/ed25519.js";
import { base64urlnopad } from "@scure/base";
import { report_usage, type CoreFetcher } from "../../src/admit.ts";
import { pop_message } from "../../src/crypto.ts";
import { MachineRoom, type RelayWorkerEnv } from "../../src/machine-room.ts";
import { CLOSE_QUOTA, encode_binary_frame, FrameKind, MAX_FRAME_BYTES } from "../../src/protocol.ts";

class FakeWebSocket {
  attachment: unknown = null;
  closed = false;
  closeCode: number | null = null;
  closeReason: string | null = null;
  readonly sentText: string[] = [];
  readonly sentBinary: Uint8Array[] = [];

  serializeAttachment(value: unknown): void {
    this.attachment = structuredClone(value);
  }

  deserializeAttachment(): unknown {
    return this.attachment === null ? null : structuredClone(this.attachment);
  }

  send(data: string | ArrayBuffer | ArrayBufferView): void {
    if (this.closed) {
      throw new Error("socket is closed");
    }
    if (typeof data === "string") {
      this.sentText.push(data);
      return;
    }
    if (data instanceof ArrayBuffer) {
      this.sentBinary.push(new Uint8Array(data.slice(0)));
      return;
    }
    this.sentBinary.push(new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)));
  }

  close(code?: number, reason?: string): void {
    if (this.closed) return;
    this.closed = true;
    this.closeCode = code ?? 1000;
    this.closeReason = reason ?? "";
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

class FakeDurableObjectState {
  readonly sockets: FakeWebSocket[] = [];
  readonly waitUntilPromises: Promise<unknown>[] = [];

  readonly storage = { getAlarm: async () => null, setAlarm: async () => {} };

  setWebSocketAutoResponse(_pair?: unknown): void {}

  acceptWebSocket(ws: WebSocket): void {
    this.sockets.push(ws as unknown as FakeWebSocket);
  }

  getWebSockets(): WebSocket[] {
    return this.sockets.filter((ws) => !ws.closed) as unknown as WebSocket[];
  }

  waitUntil(promise: Promise<unknown>): void {
    this.waitUntilPromises.push(promise);
  }

  async flushWaitUntil(): Promise<void> {
    while (this.waitUntilPromises.length > 0) {
      const batch = this.waitUntilPromises.splice(0, this.waitUntilPromises.length);
      await Promise.all(batch);
    }
  }
}

const originalWebSocketPair = (globalThis as Record<string, unknown>).WebSocketPair;
const originalWebSocketRequestResponsePair = (globalThis as Record<string, unknown>).WebSocketRequestResponsePair;
const OriginalResponse = globalThis.Response;

class WorkersResponse extends OriginalResponse {
  override readonly webSocket: WebSocket | null = null;

  constructor(body?: BodyInit | null, init?: ResponseInit & { webSocket?: WebSocket | null }) {
    if (init?.status === 101) {
      super(null, { ...init, status: 200 });
      Object.defineProperty(this, "status", { value: 101 });
      this.webSocket = init.webSocket ?? null;
      return;
    }
    super(body, init);
  }
}

beforeEach(() => {
  (globalThis as Record<string, unknown>).WebSocketPair = FakeWebSocketPair;
  (globalThis as Record<string, unknown>).WebSocketRequestResponsePair = FakeWebSocketRequestResponsePair;
  (globalThis as Record<string, unknown>).Response = WorkersResponse;
});

afterEach(() => {
  if (originalWebSocketPair === undefined) {
    delete (globalThis as Record<string, unknown>).WebSocketPair;
  } else {
    (globalThis as Record<string, unknown>).WebSocketPair = originalWebSocketPair;
  }
  if (originalWebSocketRequestResponsePair === undefined) {
    delete (globalThis as Record<string, unknown>).WebSocketRequestResponsePair;
  } else {
    (globalThis as Record<string, unknown>).WebSocketRequestResponsePair = originalWebSocketRequestResponsePair;
  }
  globalThis.Response = OriginalResponse;
});

interface PeerIdentity {
  readonly role: "forge" | "client";
  readonly ticket: string;
  readonly priv: Uint8Array;
  readonly pubX: string;
}

const to_array_buffer = (bytes: Uint8Array): ArrayBuffer => {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
};

const make_peer = (role: "forge" | "client", ticket: string): PeerIdentity => {
  const priv = ed25519.utils.randomSecretKey();
  const pub = ed25519.getPublicKey(priv);
  return { role, ticket, priv, pubX: base64urlnopad.encode(pub) };
};

const connect_and_authenticate = async (
  room: MachineRoom,
  state: FakeDurableObjectState,
  account_id: string,
  machine_id: string,
  peer: PeerIdentity,
): Promise<FakeWebSocket> => {
  const beforeCount = state.sockets.length;
  await room.fetch(
    new Request(`https://room.internal/ws?account=${account_id}&machine=${machine_id}`, {
      headers: { upgrade: "websocket" },
    }),
  );
  const ws = state.sockets[beforeCount]!;
  expect(ws).toBeDefined();

  await room.webSocketMessage(ws as unknown as WebSocket, JSON.stringify({ v: 1, ticket: peer.ticket }));
  const challenge = JSON.parse(ws.sentText.at(-1) ?? "{}") as { t?: string; nonce?: string };
  expect(challenge.t).toBe("challenge");
  expect(typeof challenge.nonce).toBe("string");

  const sig = base64urlnopad.encode(ed25519.sign(pop_message(account_id, machine_id, challenge.nonce!), peer.priv));
  await room.webSocketMessage(
    ws as unknown as WebSocket,
    JSON.stringify({ v: 1, t: "authenticate", sig }),
  );
  const ready = JSON.parse(ws.sentText.at(-1) ?? "{}") as { t?: string; role?: string };
  expect(ready.t).toBe("ready");
  expect(ready.role).toBe(peer.role);
  return ws;
};

describe("report_usage", () => {
  it("decodes bytes_remaining from Core /internal/relay/usage", async () => {
    const fetcher: CoreFetcher = {
      async fetch() {
        return Response.json({
          plan: "free",
          period: "2026-12",
          bytes_used: 10 * 1024 * 1024,
          bytes_limit: 15 * 1024 * 1024,
          bytes_remaining: 5 * 1024 * 1024,
          resets_at: "2027-01-01T00:00:00.000Z",
        });
      },
    };
    const res = await Effect.runPromise(
      report_usage({ fetcher }, { account_id: "acct_01TEST", delta_bytes: 10 * 1024 * 1024 }),
    );
    expect(res).toEqual({ bytes_remaining: 5 * 1024 * 1024 });
  });

  it("returns null on non-positive delta or transient Core failure", async () => {
    const failingFetcher: CoreFetcher = {
      async fetch() {
        return new Response("unavailable", { status: 503 });
      },
    };
    const zero = await Effect.runPromise(
      report_usage({ fetcher: failingFetcher }, { account_id: "acct_01TEST", delta_bytes: 0 }),
    );
    expect(zero).toBeNull();

    const failed = await Effect.runPromise(
      report_usage({ fetcher: failingFetcher }, { account_id: "acct_01TEST", delta_bytes: 1024 }),
    );
    expect(failed).toBeNull();
  });
});

describe("MachineRoom quota enforcement", () => {
  const ACCOUNT_ID = "acct_01TESTQUOTA";
  const MACHINE_ID = "mch_01TESTQUOTA";

  it("closes sockets with CLOSE_QUOTA (4429) and stops forwarding once 15 MiB quota is exceeded across multiple 10 MiB flushes", async () => {
    const QUOTA_LIMIT_BYTES = 15 * 1024 * 1024;
    let coreBytesUsed = 0;
    const forgePeer = make_peer("forge", "rtk_forge_ticket_123456");
    const clientPeer = make_peer("client", "rtk_client_ticket_123456");

    const coreFetcher: CoreFetcher = {
      async fetch(input, init) {
        const url = new URL(typeof input === "string" ? input : input.toString());
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        if (url.pathname === "/internal/relay/admit") {
          const peer = body.ticket === forgePeer.ticket ? forgePeer : clientPeer;
          return Response.json({
            account_id: ACCOUNT_ID,
            machine_id: MACHINE_ID,
            role: peer.role,
            cnf_pub_x: peer.pubX,
            quota_remaining_bytes: Math.max(0, QUOTA_LIMIT_BYTES - coreBytesUsed),
          });
        }
        if (url.pathname === "/internal/relay/usage") {
          const delta = Number(body.deltaBytes ?? 0);
          coreBytesUsed += delta;
          return Response.json({
            plan: "free",
            period: "2026-12",
            bytes_used: coreBytesUsed,
            bytes_limit: QUOTA_LIMIT_BYTES,
            bytes_remaining: Math.max(0, QUOTA_LIMIT_BYTES - coreBytesUsed),
            resets_at: "2027-01-01T00:00:00.000Z",
          });
        }
        return new Response("not found", { status: 404 });
      },
    };

    const state = new FakeDurableObjectState();
    const env = {
      MACHINE_ROOM: {} as DurableObjectNamespace,
      CORE: coreFetcher,
    } satisfies RelayWorkerEnv;
    const room = new MachineRoom(state as unknown as DurableObjectState, env);

    const forgeWs = await connect_and_authenticate(room, state, ACCOUNT_ID, MACHINE_ID, forgePeer);
    const clientWs = await connect_and_authenticate(room, state, ACCOUNT_ID, MACHINE_ID, clientPeer);

    const payload = new Uint8Array(MAX_FRAME_BYTES - 4);
    payload.fill(0x41);
    const frame = encode_binary_frame({ kind: FrameKind.Noise, channel_id: 1, payload });

    for (let i = 0; i < 128; i++) {
      if (clientWs.closed) break;
      await room.webSocketMessage(clientWs as unknown as WebSocket, to_array_buffer(frame));
    }
    await state.flushWaitUntil();

    const forwardedBytes = forgeWs.sentBinary.reduce((sum, buf) => sum + buf.byteLength, 0);
    expect(clientWs.closed).toBe(true);
    expect(clientWs.closeCode).toBe(CLOSE_QUOTA);
    expect(forgeWs.closed).toBe(true);
    expect(forgeWs.closeCode).toBe(CLOSE_QUOTA);
    expect(forwardedBytes).toBeLessThanOrEqual(QUOTA_LIMIT_BYTES);
    expect(forwardedBytes).toBe(QUOTA_LIMIT_BYTES);
    expect(coreBytesUsed).toBe(QUOTA_LIMIT_BYTES);
  });

  it("closes active sockets when Core reports 0 bytes_remaining on flush", async () => {
    const ADMIT_QUOTA_BYTES = 25 * 1024 * 1024;
    const forgePeer = make_peer("forge", "rtk_forge_reconcile_123");
    const clientPeer = make_peer("client", "rtk_client_reconcile_123");

    const coreFetcher: CoreFetcher = {
      async fetch(input, init) {
        const url = new URL(typeof input === "string" ? input : input.toString());
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        if (url.pathname === "/internal/relay/admit") {
          const peer = body.ticket === forgePeer.ticket ? forgePeer : clientPeer;
          return Response.json({
            account_id: ACCOUNT_ID,
            machine_id: MACHINE_ID,
            role: peer.role,
            cnf_pub_x: peer.pubX,
            quota_remaining_bytes: ADMIT_QUOTA_BYTES,
          });
        }
        if (url.pathname === "/internal/relay/usage") {
          // Simulate another room exhausting the rest of the account quota
          return Response.json({
            plan: "free",
            period: "2026-12",
            bytes_used: ADMIT_QUOTA_BYTES,
            bytes_limit: ADMIT_QUOTA_BYTES,
            bytes_remaining: 0,
            resets_at: "2027-01-01T00:00:00.000Z",
          });
        }
        return new Response("not found", { status: 404 });
      },
    };

    const state = new FakeDurableObjectState();
    const room = new MachineRoom(state as unknown as DurableObjectState, {
      MACHINE_ROOM: {} as DurableObjectNamespace,
      CORE: coreFetcher,
    });

    const forgeWs = await connect_and_authenticate(room, state, ACCOUNT_ID, MACHINE_ID, forgePeer);
    const clientWs = await connect_and_authenticate(room, state, ACCOUNT_ID, MACHINE_ID, clientPeer);

    const payload = new Uint8Array(MAX_FRAME_BYTES - 4);
    const frame = encode_binary_frame({ kind: FrameKind.Noise, channel_id: 1, payload });

    // 40 frames = 10 MiB triggers the first background usage flush
    for (let i = 0; i < 40; i++) {
      await room.webSocketMessage(clientWs as unknown as WebSocket, to_array_buffer(frame));
    }
    await state.flushWaitUntil();

    expect(clientWs.closed).toBe(true);
    expect(clientWs.closeCode).toBe(CLOSE_QUOTA);
    expect(forgeWs.closed).toBe(true);
    expect(forgeWs.closeCode).toBe(CLOSE_QUOTA);
  });

  it("keeps locally decremented quota when /internal/relay/usage fails transiently", async () => {
    const QUOTA_LIMIT_BYTES = 15 * 1024 * 1024;
    const forgePeer = make_peer("forge", "rtk_forge_transient_123");
    const clientPeer = make_peer("client", "rtk_client_transient_123");

    const coreFetcher: CoreFetcher = {
      async fetch(input, init) {
        const url = new URL(typeof input === "string" ? input : input.toString());
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        if (url.pathname === "/internal/relay/admit") {
          const peer = body.ticket === forgePeer.ticket ? forgePeer : clientPeer;
          return Response.json({
            account_id: ACCOUNT_ID,
            machine_id: MACHINE_ID,
            role: peer.role,
            cnf_pub_x: peer.pubX,
            quota_remaining_bytes: QUOTA_LIMIT_BYTES,
          });
        }
        if (url.pathname === "/internal/relay/usage") {
          return new Response("core temporarily unavailable", { status: 503 });
        }
        return new Response("not found", { status: 404 });
      },
    };

    const state = new FakeDurableObjectState();
    const room = new MachineRoom(state as unknown as DurableObjectState, {
      MACHINE_ROOM: {} as DurableObjectNamespace,
      CORE: coreFetcher,
    });

    const forgeWs = await connect_and_authenticate(room, state, ACCOUNT_ID, MACHINE_ID, forgePeer);
    const clientWs = await connect_and_authenticate(room, state, ACCOUNT_ID, MACHINE_ID, clientPeer);

    const payload = new Uint8Array(MAX_FRAME_BYTES - 4);
    const frame = encode_binary_frame({ kind: FrameKind.Noise, channel_id: 1, payload });

    for (let i = 0; i < 80; i++) {
      if (clientWs.closed) break;
      await room.webSocketMessage(clientWs as unknown as WebSocket, to_array_buffer(frame));
      if (i === 39) {
        await state.flushWaitUntil();
      }
    }
    await state.flushWaitUntil();

    const forwardedBytes = forgeWs.sentBinary.reduce((sum, buf) => sum + buf.byteLength, 0);
    expect(clientWs.closed).toBe(true);
    expect(clientWs.closeCode).toBe(CLOSE_QUOTA);
    expect(forgeWs.closed).toBe(true);
    expect(forgeWs.closeCode).toBe(CLOSE_QUOTA);
    expect(forwardedBytes).toBe(QUOTA_LIMIT_BYTES);
  });

  it("persists decremented quota in socket attachments across Durable Object hibernation", async () => {
    const QUOTA_LIMIT_BYTES = 15 * 1024 * 1024;
    let coreBytesUsed = 0;
    const forgePeer = make_peer("forge", "rtk_forge_hibernate_123");
    const clientPeer = make_peer("client", "rtk_client_hibernate_123");

    const coreFetcher: CoreFetcher = {
      async fetch(input, init) {
        const url = new URL(typeof input === "string" ? input : input.toString());
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        if (url.pathname === "/internal/relay/admit") {
          const peer = body.ticket === forgePeer.ticket ? forgePeer : clientPeer;
          return Response.json({
            account_id: ACCOUNT_ID,
            machine_id: MACHINE_ID,
            role: peer.role,
            cnf_pub_x: peer.pubX,
            quota_remaining_bytes: Math.max(0, QUOTA_LIMIT_BYTES - coreBytesUsed),
          });
        }
        if (url.pathname === "/internal/relay/usage") {
          const delta = Number(body.deltaBytes ?? 0);
          coreBytesUsed += delta;
          return Response.json({
            plan: "free",
            period: "2026-12",
            bytes_used: coreBytesUsed,
            bytes_limit: QUOTA_LIMIT_BYTES,
            bytes_remaining: Math.max(0, QUOTA_LIMIT_BYTES - coreBytesUsed),
            resets_at: "2027-01-01T00:00:00.000Z",
          });
        }
        return new Response("not found", { status: 404 });
      },
    };

    const state = new FakeDurableObjectState();
    const env: RelayWorkerEnv = {
      MACHINE_ROOM: {} as DurableObjectNamespace,
      CORE: coreFetcher,
    };
    const roomBeforeHibernation = new MachineRoom(state as unknown as DurableObjectState, env);

    const forgeWs = await connect_and_authenticate(roomBeforeHibernation, state, ACCOUNT_ID, MACHINE_ID, forgePeer);
    const clientWs = await connect_and_authenticate(roomBeforeHibernation, state, ACCOUNT_ID, MACHINE_ID, clientPeer);

    const payload = new Uint8Array(MAX_FRAME_BYTES - 4);
    const frame = encode_binary_frame({ kind: FrameKind.Noise, channel_id: 1, payload });

    // Relay 10 MiB (40 frames) -> flushes 10 MiB and persists 5 MiB remaining in socket attachments
    for (let i = 0; i < 40; i++) {
      await roomBeforeHibernation.webSocketMessage(clientWs as unknown as WebSocket, to_array_buffer(frame));
    }
    await state.flushWaitUntil();
    expect(clientWs.closed).toBe(false);

    // Simulate Durable Object hibernation: fresh MachineRoom instance over the same state/sockets
    const roomAfterHibernation = new MachineRoom(state as unknown as DurableObjectState, env);

    for (let i = 0; i < 40; i++) {
      if (clientWs.closed) break;
      await roomAfterHibernation.webSocketMessage(clientWs as unknown as WebSocket, to_array_buffer(frame));
    }
    await state.flushWaitUntil();

    const forwardedBytes = forgeWs.sentBinary.reduce((sum, buf) => sum + buf.byteLength, 0);
    expect(clientWs.closed).toBe(true);
    expect(clientWs.closeCode).toBe(CLOSE_QUOTA);
    expect(forgeWs.closed).toBe(true);
    expect(forgeWs.closeCode).toBe(CLOSE_QUOTA);
    expect(forwardedBytes).toBe(QUOTA_LIMIT_BYTES);
    expect(coreBytesUsed).toBe(QUOTA_LIMIT_BYTES);
  });
});
