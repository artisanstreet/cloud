import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ed25519 } from "@noble/curves/ed25519.js";
import { base64urlnopad } from "@scure/base";
import worker from "../../src/index.ts";
import { Quota } from "../../src/admit.ts";
import { MachineRoom, type RelayWorkerEnv } from "../../src/machine-room.ts";
import { pop_message } from "../../src/crypto.ts";
import {
  CLOSE_POLICY,
  CLOSE_QUOTA,
  CLOSE_REPLACED,
  CLOSE_REVOKED,
  FrameKind,
  type FrameKindValue,
} from "../../src/protocol.ts";

interface SentRecord {
  readonly data: string | ArrayBuffer | ArrayBufferView;
}

interface CloseRecord {
  readonly code: number | undefined;
  readonly reason: string | undefined;
}

class FakeWebSocket {
  attachment: unknown = null;
  readonly sent: SentRecord[] = [];
  readonly closes: CloseRecord[] = [];
  deserialize_calls = 0;
  serialize_calls = 0;
  throw_on_send = false;
  closed = false;

  get readyState(): number {
    return this.closed ? 3 : 1;
  }

  constructor(initial_attachment?: unknown) {
    if (initial_attachment !== undefined) {
      this.attachment = initial_attachment;
    }
  }

  serializeAttachment(att: unknown): void {
    this.serialize_calls += 1;
    this.attachment = structuredClone(att);
  }

  deserializeAttachment(): unknown {
    this.deserialize_calls += 1;
    return this.attachment === null ? null : structuredClone(this.attachment);
  }

  send(data: string | ArrayBuffer | ArrayBufferView): void {
    if (this.throw_on_send) {
      throw new Error("simulated send failure");
    }
    this.sent.push({ data });
  }

  close(code?: number, reason?: string): void {
    this.closed = true;
    this.closes.push({ code, reason });
  }
}

class FakeDurableObjectState {
  sockets: FakeWebSocket[];
  get_websockets_calls = 0;
  readonly wait_until_promises: Promise<unknown>[] = [];

  constructor(initial_sockets: FakeWebSocket[] = []) {
    this.sockets = [...initial_sockets];
  }

  readonly storage = { getAlarm: async () => null, setAlarm: async () => {} };

  setWebSocketAutoResponse(_pair: unknown): void {}

  acceptWebSocket(ws: WebSocket): void {
    this.sockets.push(ws as unknown as FakeWebSocket);
  }

  getWebSockets(): WebSocket[] {
    this.get_websockets_calls += 1;
    return this.sockets.filter((s) => !s.closed) as unknown as WebSocket[];
  }

  waitUntil(promise: Promise<unknown>): void {
    this.wait_until_promises.push(promise);
  }
}

const make_frame_buffer = (kind: FrameKindValue, channel_id: number, payload_bytes = 8): ArrayBuffer => {
  const buf = new ArrayBuffer(4 + payload_bytes);
  const view = new Uint8Array(buf);
  view[0] = 1;
  view[1] = kind;
  view[2] = (channel_id >> 8) & 0xff;
  view[3] = channel_id & 0xff;
  for (let i = 0; i < payload_bytes; i++) {
    view[4 + i] = (i + 1) & 0xff;
  }
  return buf;
};

const make_attachment = (
  conn_id: string,
  role: "client" | "forge",
  overrides: Record<string, unknown> = {},
) => ({
  conn_id,
  account_id: "acct_test",
  machine_id: "mch_test",
  phase: "ready" as const,
  role,
  quota: Quota.Limited({ remaining: 1_000_000_000 }),
  ...overrides,
});

describe("MachineRoom socket index and zero-copy forwarding", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "WebSocketRequestResponsePair",
      class {
        request: string;
        response: string;
        constructor(request: string, response: string) {
          this.request = request;
          this.response = response;
        }
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("delivers the first Forge event after each hibernation and never revives a closed channel", async () => {
    const first = new FakeWebSocket(make_attachment("first", "client"));
    const second = new FakeWebSocket(make_attachment("second", "client"));
    const forge = new FakeWebSocket(make_attachment("forge", "forge"));
    const state = new FakeDurableObjectState([first, second, forge]);
    const wake = () => new MachineRoom(state as unknown as DurableObjectState, {
      MACHINE_ROOM: {} as DurableObjectNamespace,
    });
    const start = wake();
    await start.webSocketMessage(first as unknown as WebSocket, make_frame_buffer(FrameKind.Open, 1, 0));
    await start.webSocketMessage(first as unknown as WebSocket, make_frame_buffer(FrameKind.Open, 65535, 0));
    await start.webSocketMessage(second as unknown as WebSocket, make_frame_buffer(FrameKind.Open, 422, 0));
    const beat = make_frame_buffer(FrameKind.Noise, 65535);
    const update = make_frame_buffer(FrameKind.Noise, 422);
    const close = make_frame_buffer(FrameKind.Close, 1, 0);
    const resumed = wake();
    await resumed.webSocketMessage(forge as unknown as WebSocket, beat);
    await resumed.webSocketMessage(forge as unknown as WebSocket, update);
    await resumed.webSocketMessage(forge as unknown as WebSocket, close);
    expect(first.sent.map(({ data }) => data)).toEqual([beat, close]);
    expect(second.sent.map(({ data }) => data)).toEqual([update]);
    await resumed.webSocketMessage(second as unknown as WebSocket, make_frame_buffer(FrameKind.Close, 422, 0));
    const later = wake();
    await later.webSocketMessage(forge as unknown as WebSocket, make_frame_buffer(FrameKind.Noise, 1));
    await later.webSocketMessage(forge as unknown as WebSocket, update);
    await later.webSocketMessage(forge as unknown as WebSocket, beat);
    expect(first.sent.map(({ data }) => data)).toEqual([beat, close, beat]);
    expect(second.sent.map(({ data }) => data)).toEqual([update]);
  });

  it("tells the Forge to stop a subscription when the client disconnect wakes the room", async () => {
    const client = new FakeWebSocket(make_attachment("phone", "client"));
    const forge = new FakeWebSocket(make_attachment("forge", "forge"));
    const state = new FakeDurableObjectState([client, forge]);
    const wake = () => new MachineRoom(state as unknown as DurableObjectState, {
      MACHINE_ROOM: {} as DurableObjectNamespace,
    });
    await wake().webSocketMessage(client as unknown as WebSocket, make_frame_buffer(FrameKind.Open, 451, 0));
    client.closed = true;
    await wake().webSocketClose(client as unknown as WebSocket, 1000, "background");
    expect(forge.sent).toHaveLength(2);
    expect(forge.sent[1]!.data).toEqual(new Uint8Array(make_frame_buffer(FrameKind.Close, 451, 0)));
  });

  it("rejects an overlapping client channel without moving its subscription or closing its owner", async () => {
    const phone = new FakeWebSocket(make_attachment("phone", "client"));
    const desktop = new FakeWebSocket(make_attachment("desktop", "client"));
    const forge = new FakeWebSocket(make_attachment("forge", "forge"));
    const state = new FakeDurableObjectState([phone, desktop, forge]);
    const wake = () => new MachineRoom(state as unknown as DurableObjectState, {
      MACHINE_ROOM: {} as DurableObjectNamespace,
    });
    const open = make_frame_buffer(FrameKind.Open, 749, 0);
    const update = make_frame_buffer(FrameKind.Noise, 749);
    await wake().webSocketMessage(phone as unknown as WebSocket, open);
    await wake().webSocketMessage(desktop as unknown as WebSocket, open);
    expect(desktop.sent).toHaveLength(1);
    expect(desktop.sent[0]!.data).toEqual(new Uint8Array(make_frame_buffer(FrameKind.Close, 749, 0)));
    expect(forge.sent).toHaveLength(1);
    await wake().webSocketMessage(forge as unknown as WebSocket, update);
    expect(phone.sent.map(({ data }) => data)).toEqual([update]);
    await wake().webSocketMessage(phone as unknown as WebSocket, make_frame_buffer(FrameKind.Close, 749, 0));
    await wake().webSocketMessage(desktop as unknown as WebSocket, open);
    await wake().webSocketMessage(forge as unknown as WebSocket, update);
    expect(desktop.sent[1]!.data).toBe(update);
  });

  it("forgets the previous Forge's channels when a replacement wakes the room", async () => {
    const phone = new FakeWebSocket(make_attachment("phone", "client"));
    const desktop = new FakeWebSocket(make_attachment("desktop", "client"));
    const old = new FakeWebSocket(make_attachment("previous", "forge"));
    const replacement = new FakeWebSocket(make_attachment("next", "forge"));
    const state = new FakeDurableObjectState([phone, desktop, old]);
    const wake = () => new MachineRoom(state as unknown as DurableObjectState, {
      MACHINE_ROOM: {} as DurableObjectNamespace,
    });
    const open = make_frame_buffer(FrameKind.Open, 12, 0);
    await wake().webSocketMessage(phone as unknown as WebSocket, open);
    old.closed = true;
    state.sockets.push(replacement);
    const update = make_frame_buffer(FrameKind.Noise, 12);
    await wake().webSocketMessage(replacement as unknown as WebSocket, update);
    expect(phone.sent).toHaveLength(0);
    await wake().webSocketMessage(desktop as unknown as WebSocket, open);
    phone.closed = true;
    await wake().webSocketClose(phone as unknown as WebSocket, 1000, "");
    expect(replacement.sent.map(({ data }) => data)).toEqual([open]);
    await wake().webSocketMessage(replacement as unknown as WebSocket, update);
    expect(desktop.sent[0]!.data).toBe(update);
  });

  it("hydrates once after hibernation wake and performs zero scans or deserializations on subsequent frames", async () => {
    const clients = Array.from({ length: 64 }, (_, i) => new FakeWebSocket(make_attachment(`client-${i}`, "client")));
    const forge = new FakeWebSocket(make_attachment("forge-0", "forge"));
    const all_sockets = [...clients, forge];
    const state = new FakeDurableObjectState(all_sockets);

    const room = new MachineRoom(state as unknown as DurableObjectState, {
      MACHINE_ROOM: {} as DurableObjectNamespace,
    });

    const sender = clients[63]!;
    const open_buf = make_frame_buffer(FrameKind.Open, 7, 0);
    await room.webSocketMessage(sender as unknown as WebSocket, open_buf);

    expect(state.get_websockets_calls).toBe(1);
    for (const s of all_sockets) {
      expect(s.deserialize_calls).toBe(1);
    }
    expect(forge.sent).toHaveLength(1);
    expect(forge.sent[0]!.data).toBe(open_buf);

    state.get_websockets_calls = 0;
    for (const s of all_sockets) {
      s.deserialize_calls = 0;
    }

    const c2f_buf = make_frame_buffer(FrameKind.Noise, 7, 1024);
    const f2c_buf = make_frame_buffer(FrameKind.Noise, 7, 2048);

    for (let i = 0; i < 10; i++) {
      await room.webSocketMessage(sender as unknown as WebSocket, c2f_buf);
      await room.webSocketMessage(forge as unknown as WebSocket, f2c_buf);
    }

    expect(state.get_websockets_calls).toBe(0);
    for (const s of all_sockets) {
      expect(s.deserialize_calls).toBe(0);
    }
    expect(forge.sent).toHaveLength(11);
    expect(forge.sent[1]!.data).toBe(c2f_buf);
    expect(sender.sent).toHaveLength(10);
    expect(sender.sent[0]!.data).toBe(f2c_buf);
  });

  it("cleans up client index and notifies forge on client close", async () => {
    const client = new FakeWebSocket(make_attachment("client-1", "client"));
    const forge = new FakeWebSocket(make_attachment("forge-1", "forge"));
    const state = new FakeDurableObjectState([client, forge]);
    const room = new MachineRoom(state as unknown as DurableObjectState, {
      MACHINE_ROOM: {} as DurableObjectNamespace,
    });

    await room.webSocketMessage(client as unknown as WebSocket, make_frame_buffer(FrameKind.Open, 12, 0));
    expect(forge.sent).toHaveLength(1);

    await room.webSocketClose(client as unknown as WebSocket, 1000, "background");
    expect(client.closes).toEqual([{ code: 1000, reason: "background" }]);

    expect(forge.sent).toHaveLength(2);
    const close_frame = forge.sent[1]!.data as Uint8Array;
    expect(close_frame).toBeInstanceOf(Uint8Array);
    expect(close_frame[0]).toBe(1);
    expect(close_frame[1]).toBe(FrameKind.Close);
    expect(((close_frame[2] ?? 0) << 8) | (close_frame[3] ?? 0)).toBe(12);

    await room.webSocketMessage(forge as unknown as WebSocket, make_frame_buffer(FrameKind.Noise, 12, 16));
    expect(client.sent).toHaveLength(0);
  });

  it("acknowledges an empty Close without sending a reserved status and skips transport loss", async () => {
    const empty = new FakeWebSocket(make_attachment("empty", "client"));
    const lost = new FakeWebSocket(make_attachment("lost", "client"));
    const state = new FakeDurableObjectState([empty, lost]);
    const room = new MachineRoom(state as unknown as DurableObjectState, {
      MACHINE_ROOM: {} as DurableObjectNamespace,
    });

    await room.webSocketClose(empty as unknown as WebSocket, 1005, "");
    await room.webSocketClose(lost as unknown as WebSocket, 1006, "");
    expect(empty.closes).toEqual([{ code: undefined, reason: undefined }]);
    expect(lost.closes).toEqual([]);
  });

  it("cleans up forge index on forge disconnect and reports forge_offline to clients", async () => {
    const client = new FakeWebSocket(make_attachment("client-1", "client"));
    const forge = new FakeWebSocket(make_attachment("forge-1", "forge"));
    const state = new FakeDurableObjectState([client, forge]);
    const room = new MachineRoom(state as unknown as DurableObjectState, {
      MACHINE_ROOM: {} as DurableObjectNamespace,
    });

    await room.webSocketMessage(client as unknown as WebSocket, make_frame_buffer(FrameKind.Open, 5, 0));
    expect(forge.sent).toHaveLength(1);

    forge.closed = true;
    await room.webSocketClose(forge as unknown as WebSocket, 1006, "");
    expect(forge.closes).toHaveLength(0);

    expect(client.sent).toHaveLength(1);
    expect(JSON.parse(client.sent[0]!.data as string)).toEqual({
      v: 1,
      t: "presence",
      forge_online: false,
    });

    await room.webSocketMessage(client as unknown as WebSocket, make_frame_buffer(FrameKind.Noise, 5, 8));
    expect(forge.sent).toHaveLength(1);
    expect(JSON.parse(client.sent[1]!.data as string)).toMatchObject({
      v: 1,
      t: "error",
      code: "forge_offline",
    });
  });

  it("replaces existing forge with CLOSE_REPLACED and keeps new forge indexed if old forge closes later", async () => {
    const priv = ed25519.utils.randomSecretKey();
    const pub_b64u = base64urlnopad.encode(ed25519.getPublicKey(priv));

    const client = new FakeWebSocket(make_attachment("client-1", "client"));
    const old_forge = new FakeWebSocket(make_attachment("forge-old", "forge"));
    const new_forge = new FakeWebSocket({
      conn_id: "forge-new",
      account_id: "acct_test",
      machine_id: "mch_test",
      phase: "hello",
    });
    const state = new FakeDurableObjectState([client, old_forge, new_forge]);

    const env: RelayWorkerEnv = {
      MACHINE_ROOM: {} as DurableObjectNamespace,
      CORE: {
        async fetch() {
          return Response.json({
            account_id: "acct_test",
            machine_id: "mch_test",
            role: "forge",
            cnf_pub_x: pub_b64u,
            quota_remaining_bytes: 1_000_000_000,
          });
        },
      },
    };
    const room = new MachineRoom(state as unknown as DurableObjectState, env);

    await room.webSocketMessage(
      new_forge as unknown as WebSocket,
      JSON.stringify({ v: 1, ticket: "ticket_1234567890" }),
    );
    const challenge = JSON.parse(new_forge.sent[0]!.data as string) as { nonce: string };
    const sig = base64urlnopad.encode(ed25519.sign(pop_message("acct_test", "mch_test", challenge.nonce), priv));

    await room.webSocketMessage(
      new_forge as unknown as WebSocket,
      JSON.stringify({ v: 1, t: "authenticate", sig }),
    );

    expect(old_forge.closes).toEqual([{ code: CLOSE_REPLACED, reason: "forge-replaced" }]);

    await room.webSocketClose(old_forge as unknown as WebSocket, CLOSE_REPLACED, "forge-replaced");
    expect(old_forge.closes).toHaveLength(1);

    const buf = make_frame_buffer(FrameKind.Open, 9, 4);
    await room.webSocketMessage(client as unknown as WebSocket, buf);
    expect(old_forge.sent).toHaveLength(0);
    expect(new_forge.sent[new_forge.sent.length - 1]!.data).toBe(buf);
  });

  it("unindexes forge and client sockets when send throws", async () => {
    const client = new FakeWebSocket(make_attachment("client-1", "client"));
    const forge = new FakeWebSocket(make_attachment("forge-1", "forge"));
    const state = new FakeDurableObjectState([client, forge]);
    const room = new MachineRoom(state as unknown as DurableObjectState, {
      MACHINE_ROOM: {} as DurableObjectNamespace,
    });

    await room.webSocketMessage(client as unknown as WebSocket, make_frame_buffer(FrameKind.Open, 3, 4));
    expect(forge.sent).toHaveLength(1);

    client.throw_on_send = true;
    await room.webSocketMessage(forge as unknown as WebSocket, make_frame_buffer(FrameKind.Noise, 3, 4));
    expect(client.closes).toEqual([{ code: 1011, reason: "send-failed" }]);

    client.throw_on_send = false;
    await room.webSocketMessage(forge as unknown as WebSocket, make_frame_buffer(FrameKind.Noise, 3, 4));
    expect(client.sent).toHaveLength(0);

    const client2 = new FakeWebSocket(make_attachment("client-2", "client"));
    state.sockets.push(client2);
    forge.throw_on_send = true;
    await room.webSocketMessage(client2 as unknown as WebSocket, make_frame_buffer(FrameKind.Open, 4, 4));
    expect(forge.closes).toEqual([{ code: 1011, reason: "send-failed" }]);

    forge.throw_on_send = false;
    await room.webSocketMessage(client2 as unknown as WebSocket, make_frame_buffer(FrameKind.Noise, 4, 4));
    expect(JSON.parse(client2.sent[0]!.data as string)).toMatchObject({
      v: 1,
      t: "error",
      code: "forge_offline",
    });
  });

  it("clears index and closes all sockets on DELETE /internal/kick", async () => {
    const client = new FakeWebSocket(make_attachment("client-1", "client"));
    const forge = new FakeWebSocket(make_attachment("forge-1", "forge"));
    const state = new FakeDurableObjectState([client, forge]);
    const room = new MachineRoom(state as unknown as DurableObjectState, {
      MACHINE_ROOM: {} as DurableObjectNamespace,
    });

    await room.webSocketMessage(client as unknown as WebSocket, make_frame_buffer(FrameKind.Open, 2, 4));
    expect(forge.sent).toHaveLength(1);

    const res = await room.fetch(new Request("https://room.internal/internal/kick", { method: "DELETE" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ kicked: true });
    expect(client.closes).toEqual([{ code: CLOSE_REVOKED, reason: "machine-revoked" }]);
    expect(forge.closes).toEqual([{ code: CLOSE_REVOKED, reason: "machine-revoked" }]);

    const new_client = new FakeWebSocket(make_attachment("client-2", "client"));
    await room.webSocketMessage(new_client as unknown as WebSocket, make_frame_buffer(FrameKind.Open, 2, 4));
    expect(forge.sent).toHaveLength(1);
    expect(JSON.parse(new_client.sent[0]!.data as string)).toMatchObject({
      v: 1,
      t: "error",
      code: "forge_offline",
    });
  });

  it("closes only the removed computer's connections when Core asks over HTTP with the shared token", async () => {
    const rooms = new Map<string, { room: MachineRoom; sockets: FakeWebSocket[] }>();
    const env: RelayWorkerEnv = {
      RELAY_INTERNAL_TOKEN: "shared-token",
      MACHINE_ROOM: {
        idFromName: (name: string) => name as unknown as DurableObjectId,
        get: (id: DurableObjectId) => {
          const name = id as unknown as string;
          const existing = rooms.get(name);
          const entry = existing ?? (() => {
            const sockets = [
              new FakeWebSocket(make_attachment(`${name}/client`, "client")),
              new FakeWebSocket(make_attachment(`${name}/forge`, "forge")),
            ];
            const state = new FakeDurableObjectState(sockets);
            return { room: new MachineRoom(state as unknown as DurableObjectState, env), sockets };
          })();
          rooms.set(name, entry);
          return {
            fetch: (input: RequestInfo | URL, init?: RequestInit) => entry.room.fetch(new Request(input, init)),
          } as unknown as DurableObjectStub;
        },
      } as unknown as DurableObjectNamespace,
    };
    const kick = (machine: string, token: string) =>
      worker.fetch(
        new Request(`https://relay.editor.artisan.st/internal/kick/acct_one/${machine}`, {
          method: "DELETE",
          headers: { "x-relay-internal-token": token },
        }),
        env,
      );
    const closes = (name: string) => rooms.get(name)?.sockets.map((socket) => socket.closes) ?? [];
    env.MACHINE_ROOM.get(env.MACHINE_ROOM.idFromName("acct_one/mch_kept"));
    env.MACHINE_ROOM.get(env.MACHINE_ROOM.idFromName("acct_one/mch_removed"));

    expect((await kick("mch_removed", "wrong-token")).status).toBe(404);
    expect(closes("acct_one/mch_removed")).toEqual([[], []]);

    expect((await kick("mch_removed", "shared-token")).status).toBe(200);
    const revoked = [{ code: CLOSE_REVOKED, reason: "machine-revoked" }];
    expect(closes("acct_one/mch_removed")).toEqual([revoked, revoked]);
    expect(closes("acct_one/mch_kept")).toEqual([[], []]);
  });

  it("preserves CLOSE_POLICY on invalid binary header and CLOSE_QUOTA on quota exceeded", async () => {
    const client = new FakeWebSocket(make_attachment("client-1", "client", { quota: Quota.Limited({ remaining: 10 }) }));
    const forge = new FakeWebSocket(make_attachment("forge-1", "forge"));
    const state = new FakeDurableObjectState([client, forge]);
    const room = new MachineRoom(state as unknown as DurableObjectState, {
      MACHINE_ROOM: {} as DurableObjectNamespace,
    });

    const bad_buf = new Uint8Array([1, FrameKind.Noise, 0, 0, 42]).buffer;
    const bad_client = new FakeWebSocket(make_attachment("client-bad", "client"));
    await room.webSocketMessage(bad_client as unknown as WebSocket, bad_buf);
    expect(bad_client.closes).toEqual([{ code: CLOSE_POLICY, reason: "channel_id 0 is reserved" }]);

    await room.webSocketMessage(client as unknown as WebSocket, make_frame_buffer(FrameKind.Noise, 1, 8));
    expect(client.closes).toEqual([{ code: CLOSE_QUOTA, reason: "quota-exceeded" }]);
  });

  it("indexes sockets accepted via fetch and cleans them up on webSocketError", async () => {
    const forge = new FakeWebSocket(make_attachment("forge-1", "forge"));
    const state = new FakeDurableObjectState([forge]);
    let accepted_server: FakeWebSocket | null = null;
    vi.stubGlobal(
      "WebSocketPair",
      class {
        0 = new FakeWebSocket();
        1 = (accepted_server = new FakeWebSocket());
      },
    );

    const priv = ed25519.utils.randomSecretKey();
    const pub_b64u = base64urlnopad.encode(ed25519.getPublicKey(priv));
    const room = new MachineRoom(state as unknown as DurableObjectState, {
      MACHINE_ROOM: {} as DurableObjectNamespace,
      CORE: {
        async fetch() {
          return Response.json({
            account_id: "acct_test",
            machine_id: "mch_test",
            role: "client",
            cnf_pub_x: pub_b64u,
            quota_remaining_bytes: 1_000_000_000,
          });
        },
      },
    });

    const upgrade_req = new Request("https://room.internal/ws?account=acct_test&machine=mch_test", {
      headers: { upgrade: "websocket" },
    });
    const orig_response = globalThis.Response;
    vi.stubGlobal(
      "Response",
      class {
        status: number;
        webSocket: unknown;
        constructor(_body: unknown, init?: { status?: number; webSocket?: unknown }) {
          this.status = init?.status ?? 200;
          this.webSocket = init?.webSocket;
        }
        static json = orig_response.json.bind(orig_response);
      },
    );

    const res = await room.fetch(upgrade_req);
    expect(res.status).toBe(101);
    expect(accepted_server).not.toBeNull();
    const server_ws = accepted_server!;

    await room.webSocketMessage(server_ws as unknown as WebSocket, JSON.stringify({ v: 1, ticket: "ticket_1234567890" }));
    const challenge = JSON.parse(server_ws.sent[0]!.data as string) as { nonce: string };
    const sig = base64urlnopad.encode(ed25519.sign(pop_message("acct_test", "mch_test", challenge.nonce), priv));
    await room.webSocketMessage(server_ws as unknown as WebSocket, JSON.stringify({ v: 1, t: "authenticate", sig }));

    state.get_websockets_calls = 0;
    server_ws.deserialize_calls = 0;
    forge.deserialize_calls = 0;
    const open_buf = make_frame_buffer(FrameKind.Open, 21, 4);
    await room.webSocketMessage(server_ws as unknown as WebSocket, open_buf);
    const reply_buf = make_frame_buffer(FrameKind.Noise, 21, 4);
    await room.webSocketMessage(forge as unknown as WebSocket, reply_buf);

    expect(state.get_websockets_calls).toBe(0);
    expect(server_ws.deserialize_calls).toBe(0);
    expect(forge.deserialize_calls).toBe(0);
    expect(forge.sent[0]!.data).toBe(open_buf);
    expect(server_ws.sent[server_ws.sent.length - 1]!.data).toBe(reply_buf);

    server_ws.closed = true;
    await room.webSocketError(server_ws as unknown as WebSocket);
    expect(forge.sent).toHaveLength(2);
    const close_frame = forge.sent[1]!.data as Uint8Array;
    expect(close_frame[1]).toBe(FrameKind.Close);
    expect(((close_frame[2] ?? 0) << 8) | (close_frame[3] ?? 0)).toBe(21);
  });
});
