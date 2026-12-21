import { Data, Effect, Either, Match, Schema } from "effect";
import { CLOSE_POLICY, HANDSHAKE_TIMEOUT_MS, MAX_FRAME_BYTES } from "./protocol.ts";

export const route_id = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/;

const Route = Schema.Int.pipe(Schema.between(1, 0xffffffff));
const Open = Schema.TaggedStruct("Open", {
  route: Route,
  machine: Schema.String.pipe(Schema.pattern(route_id)),
  ticket: Schema.String.pipe(Schema.minLength(10), Schema.maxLength(256)),
});
const Authenticate = Schema.TaggedStruct("Authenticate", {
  route: Route,
  sig: Schema.String.pipe(Schema.minLength(64), Schema.maxLength(128)),
});
const Close = Schema.TaggedStruct("Close", { route: Route });
const Control = Schema.TaggedStruct("Control", { route: Route, text: Schema.String });
const Closed = Schema.TaggedStruct("Closed", { route: Route, code: Schema.Int });
const decode = Schema.decodeUnknownEither(
  Schema.parseJson(Schema.Union(Open, Authenticate, Close)),
);
const MAX_ROUTES = 256;
const PREFIX = 4;

class RoomUnavailable extends Data.TaggedError("RoomUnavailable")<{
  readonly machine: string;
  readonly cause: unknown;
}> {}

type RouteState = Data.TaggedEnum<{
  Opening: {};
  Connected: { readonly socket: WebSocket };
}>;
const RouteState = Data.taggedEnum<RouteState>();

type Connect = (machine: string) => Promise<Response>;

const close = (socket: WebSocket, code = 1000) => {
  if (socket.readyState >= 2) return;
  Effect.runSync(
    Effect.try(() => socket.close(code)).pipe(
      Effect.catchAll(() => Effect.logWarning("Relay close failed", code)),
    ),
  );
};

const send = (socket: WebSocket, message: string | ArrayBuffer) =>
  socket.readyState === 1 &&
  Either.isRight(Effect.runSync(Effect.either(Effect.try(() => socket.send(message)))));

export class Fleet {
  private readonly routes = new Map<number, RouteState>();
  private readonly browser: WebSocket;
  private readonly connect: Connect;
  private last_route = 0;
  private idle: ReturnType<typeof setTimeout>;

  constructor(browser: WebSocket, connect: Connect) {
    this.browser = browser;
    this.connect = connect;
    this.idle = setTimeout(() => this.stop(CLOSE_POLICY), HANDSHAKE_TIMEOUT_MS);
    browser.binaryType = "arraybuffer";
    browser.addEventListener("message", (event) => this.receive(event.data));
    browser.addEventListener("close", () => this.stop(1000));
    browser.addEventListener("error", () => this.stop(1011));
    browser.accept();
  }

  private stop(code: number) {
    clearTimeout(this.idle);
    const active = Array.from(this.routes.values());
    this.routes.clear();
    for (const state of active) {
      if (RouteState.$is("Connected")(state)) close(state.socket);
    }
    close(this.browser, code);
  }

  private forward(message: string | ArrayBuffer) {
    if (!send(this.browser, message)) this.stop(1011);
  }

  private finish(route: number, code?: number) {
    const state = this.routes.get(route);
    if (!state) return;
    this.routes.delete(route);
    if (this.routes.size === 0) this.idle = setTimeout(() => this.stop(1000), HANDSHAKE_TIMEOUT_MS);
    if (RouteState.$is("Connected")(state)) close(state.socket);
    if (code !== undefined) this.forward(JSON.stringify(Closed.make({ route, code })));
  }

  private relay(route: number, message: string | ArrayBuffer) {
    const state = this.routes.get(route);
    if (!state) return;
    if (RouteState.$is("Opening")(state)) return this.finish(route, CLOSE_POLICY);
    if (!send(state.socket, message)) this.finish(route, 1011);
  }

  private receive(message: unknown) {
    if (message === "ping") return this.forward("pong");
    if (message instanceof ArrayBuffer) {
      if (message.byteLength < PREFIX + 4 || message.byteLength > PREFIX + MAX_FRAME_BYTES)
        return this.stop(CLOSE_POLICY);
      return this.relay(new DataView(message).getUint32(0), message.slice(PREFIX));
    }
    if (typeof message !== "string" || message.length > 2048) return this.stop(CLOSE_POLICY);
    const request = decode(message);
    if (Either.isLeft(request)) return this.stop(CLOSE_POLICY);
    Match.value(request.right).pipe(
      Match.tagsExhaustive({
        Open: (open) => this.open(open),
        Authenticate: ({ route, sig }) =>
          this.relay(route, JSON.stringify({ v: 1, t: "authenticate", sig })),
        Close: ({ route }) => this.finish(route),
      }),
    );
  }

  private open({ route, machine, ticket }: typeof Open.Type) {
    if (route <= this.last_route) return this.stop(CLOSE_POLICY);
    this.last_route = route;
    clearTimeout(this.idle);
    if (this.routes.size >= MAX_ROUTES) {
      this.forward(JSON.stringify(Closed.make({ route, code: 1013 })));
      return;
    }
    this.routes.set(route, RouteState.Opening());
    Effect.runFork(
      Effect.tryPromise({
        try: () => this.connect(machine),
        catch: (cause) => new RoomUnavailable({ machine, cause }),
      }).pipe(
        Effect.match({
          onFailure: () => this.finish(route, 1011),
          onSuccess: (response) => {
            const room = response.webSocket;
            if (!room) return this.finish(route, response.status === 503 ? 1013 : 1011);
            room.binaryType = "arraybuffer";
            room.accept();
            if (!this.routes.has(route)) return close(room);
            this.routes.set(route, RouteState.Connected({ socket: room }));
            room.addEventListener("close", (event) => this.finish(route, event.code));
            room.addEventListener("error", () => this.finish(route, 1011));
            room.addEventListener("message", (event) => {
              if (!this.routes.has(route)) return;
              const data = event.data;
              if (typeof data === "string")
                return this.forward(JSON.stringify(Control.make({ route, text: data })));
              if (!(data instanceof ArrayBuffer) || data.byteLength > MAX_FRAME_BYTES)
                return this.finish(route, CLOSE_POLICY);
              const packet = new ArrayBuffer(PREFIX + data.byteLength);
              new DataView(packet).setUint32(0, route);
              new Uint8Array(packet, PREFIX).set(new Uint8Array(data));
              this.forward(packet);
            });
            this.relay(route, JSON.stringify({ v: 1, ticket }));
          },
        }),
      ),
    );
  }
}

export const upgrade_fleet = (connect: Connect) => {
  const pair = new WebSocketPair();
  new Fleet(pair[1], connect);
  return new Response(null, { status: 101, webSocket: pair[0] });
};
