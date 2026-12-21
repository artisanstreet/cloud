import { afterEach, describe, expect, it, vi } from "vitest";
import { Fleet } from "../src/fleet.ts";
import { CLOSE_POLICY, CLOSE_QUOTA, CLOSE_REVOKED } from "../src/protocol.ts";
import worker from "../src/index.ts";
import type { RelayWorkerEnv } from "../src/machine-room.ts";

class Peer extends EventTarget {
  readonly sent: Array<string | ArrayBuffer> = [];
  readyState = 0;
  code?: number;
  readonly socket = this as unknown as WebSocket;
  accept() {
    this.readyState = 1;
  }
  close(code: number) {
    this.readyState = 3;
    this.code = code;
    this.dispatchEvent(Object.assign(new Event("close"), { code }));
  }
  send(data: string | ArrayBuffer) {
    this.sent.push(data);
    this.dispatchEvent(new Event("sent"));
  }
  receive(data: string | ArrayBuffer) {
    this.dispatchEvent(Object.assign(new Event("message"), { data }));
  }
  get response() {
    return { webSocket: this.socket } as Response;
  }
  sent_once() {
    return new Promise<void>((resolve) =>
      this.addEventListener("sent", () => resolve(), { once: true }),
    );
  }
}

const ticket = "unique-room-ticket";
const open = (client: Peer, route: number, machine: string) =>
  client.receive(JSON.stringify({ _tag: "Open", route, machine, ticket }));
const packet = (route: number, payload: number[]) => {
  const data = new ArrayBuffer(4 + payload.length);
  new DataView(data).setUint32(0, route);
  new Uint8Array(data, 4).set(payload);
  return data;
};
const stop = (client: Peer, route: number) =>
  client.receive(JSON.stringify({ _tag: "Close", route }));

afterEach(() => vi.useRealTimers());

describe("one Editor socket", () => {
  it("routes twenty computers with overlapping channel ids, keeping admission, data and close codes separate", async () => {
    const client = new Peer();
    const rooms = Array.from({ length: 20 }, () => new Peer());
    const opened = rooms.map((peer) => peer.sent_once());
    new Fleet(client.socket, async (machine) => rooms[Number(machine.slice(1))]!.response);
    for (const index of rooms.keys()) open(client, index + 1, "m" + index);
    await Promise.all(opened);
    for (const [index, room] of rooms.entries()) {
      expect(room.sent).toEqual([JSON.stringify({ v: 1, ticket })]);
      const route = index + 1;
      const text = JSON.stringify({ v: 1, t: "challenge", nonce: String(index) });
      room.receive(text);
      expect(JSON.parse(String(client.sent.pop()))).toEqual({ _tag: "Control", route, text });
      const sig = String(index).padStart(86, "a");
      client.receive(JSON.stringify({ _tag: "Authenticate", route, sig }));
      expect(JSON.parse(String(room.sent.pop()))).toEqual({ v: 1, t: "authenticate", sig });
      const payload = [1, 1, 0, 5, index, 255];
      client.receive(packet(route, payload));
      expect(room.sent.pop()).toEqual(Uint8Array.from(payload).buffer);
      room.receive(Uint8Array.from(payload).buffer);
      expect(client.sent.pop()).toEqual(packet(route, payload));
    }
    rooms[1]!.close(CLOSE_REVOKED);
    rooms[14]!.close(CLOSE_QUOTA);
    expect(client.sent.map((text) => JSON.parse(String(text)))).toEqual([
      { _tag: "Closed", route: 2, code: CLOSE_REVOKED },
      { _tag: "Closed", route: 15, code: CLOSE_QUOTA },
    ]);
    stop(client, 8);
    expect(rooms[7]!.code).toEqual(1000);
    expect(rooms[6]!.code).toBeUndefined();
    client.receive("ping");
    expect(client.sent.at(-1)).toEqual("pong");
    client.close(1000);
    expect(rooms.every((room) => room.readyState === 3)).toBe(true);
  });

  it("drops a room whose upgrade finishes after unsubscribe without sending it a ticket", async () => {
    const client = new Peer();
    const room = new Peer();
    const closed = new Promise<void>((resolve) => room.addEventListener("close", () => resolve()));
    const pending = Promise.withResolvers<Response>();
    new Fleet(client.socket, () => pending.promise);
    open(client, 1, "m");
    stop(client, 1);
    pending.resolve(room.response);
    await closed;
    expect(room.sent).toEqual([]);
    open(client, 1, "other");
    expect(client.code).toBe(CLOSE_POLICY);
  });

  it("rejects invalid machine ids and unauthenticated idle sockets before reaching any machine room", () => {
    vi.useFakeTimers();
    const dial = vi.fn<() => Promise<Response>>();
    const client = new Peer();
    new Fleet(client.socket, dial);
    open(client, 1, "../other/account");
    expect(client.code).toBe(CLOSE_POLICY);
    const idle = new Peer();
    new Fleet(idle.socket, dial);
    idle.receive("ping");
    vi.runAllTimers();
    expect(idle.code).toBe(CLOSE_POLICY);
    expect(dial).not.toHaveBeenCalled();
  });

  it("applies the browser origin policy before accepting a fleet upgrade", async () => {
    const env: RelayWorkerEnv = {
      MACHINE_ROOM: {} as DurableObjectNamespace,
      RELAY_BROWSER_ORIGINS: "https://editor.example.invalid",
    };
    const response = await worker.fetch(
      new Request("https://relay.example.invalid/v1/fleet/account", {
        headers: { origin: "https://unlisted.example.invalid", upgrade: "websocket" },
      }),
      env,
    );
    expect(response.status).toBe(403);
  });
});
