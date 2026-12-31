import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Quota } from "../../src/admit.ts";
import { MachineRoom } from "../../src/machine-room.ts";

class Socket {
  attachment: unknown;
  readonly sent: Array<string> = [];
  closed = false;

  constructor(attachment: unknown) {
    this.attachment = attachment;
  }

  get readyState() {
    return this.closed ? 3 : 1;
  }

  serializeAttachment(value: unknown) {
    this.attachment = structuredClone(value);
  }

  deserializeAttachment() {
    return structuredClone(this.attachment);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.closed = true;
  }
}

const socket = (role: "forge" | "client", overrides: Record<string, unknown> = {}) =>
  new Socket({
    conn_id: role,
    account_id: "acct_test",
    machine_id: "mch_test",
    phase: "ready",
    role,
    mcp: role === "forge",
    quota: Quota.Limited({ remaining: 1_000_000 }),
    ...overrides,
  });

const room_with = (...sockets: ReadonlyArray<Socket>) =>
  new MachineRoom(
    {
      storage: { getAlarm: async () => null, setAlarm: async () => {} },
      setWebSocketAutoResponse: () => {},
      getWebSockets: () => sockets.filter(({ closed }) => !closed),
      waitUntil: () => {},
    } as unknown as DurableObjectState,
    { MACHINE_ROOM: {} as DurableObjectNamespace },
  );

const call = (room: MachineRoom, message: unknown) =>
  room.fetch(
    new Request("https://room.internal/internal/mcp", {
      method: "POST",
      body: JSON.stringify({ connection: "conn_1", message }),
    }),
  );

const asked = async (forge: Socket, count: number) => {
  await vi.waitFor(() => expect(forge.sent).toHaveLength(count));
  return forge.sent.map((text) => JSON.parse(text) as { t: string; id: string; connection: string; message: unknown });
};

const reply = (room: MachineRoom, from: Socket, id: string, value: unknown) =>
  room.webSocketMessage(from as unknown as WebSocket, JSON.stringify({ v: 1, t: "mcp_reply", id, reply: value }));

describe("MCP calls through a machine room", () => {
  beforeEach(() => {
    vi.stubGlobal("WebSocketRequestResponsePair", class {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("matches answers to calls when Forge finishes them out of order", async () => {
    const forge = socket("forge");
    const room = room_with(forge);
    const slow = call(room, "slow");
    const quick = call(room, "quick");
    const frames = await asked(forge, 2);
    const id_of = (message: string) => frames.find((frame) => frame.message === message)!.id;
    expect(frames[0]).toMatchObject({ t: "mcp", connection: "conn_1" });
    await reply(room, forge, id_of("quick"), { done: "quick" });
    await reply(room, forge, id_of("slow"), null);
    expect(await (await quick).json()).toEqual({ reply: { done: "quick" } });
    expect(await (await slow).json()).toEqual({ reply: null });
  });

  it("tells an offline computer from one whose Forge is too old", async () => {
    expect((await call(room_with(), {})).status).toBe(503);
    const old = socket("forge", { mcp: undefined });
    expect((await call(room_with(old), {})).status).toBe(501);
    expect(old.sent).toEqual([]);
  });

  it("ends waiting calls when Forge disconnects", async () => {
    const forge = socket("forge");
    const room = room_with(forge);
    const waiting = call(room, {});
    await asked(forge, 1);
    await room.webSocketClose(forge as unknown as WebSocket, 1006, "");
    expect((await waiting).status).toBe(502);
  });

  it("gives up on a Forge that never answers", async () => {
    vi.useFakeTimers();
    const forge = socket("forge");
    const waiting = call(room_with(forge), {});
    await vi.advanceTimersByTimeAsync(56_000);
    expect((await waiting).status).toBe(504);
  });

  it("closes a client that tries to answer for Forge", async () => {
    const forge = socket("forge");
    const client = socket("client");
    const room = room_with(forge, client);
    const waiting = call(room, {});
    const [frame] = await asked(forge, 1);
    await reply(room, client, frame!.id, "forged");
    expect(client.closed).toBe(true);
    await reply(room, forge, frame!.id, "real");
    expect(await (await waiting).json()).toEqual({ reply: "real" });
  });
});
