import { Data, Deferred, Effect, Equal, Match, Schema } from "effect";
import { admit_ticket, Quota, report_usage, UsageOutcome, type CoreClientConfig, type CoreFetcher } from "./admit.ts";
import { pop_message, random_nonce, verify_ed25519 } from "./crypto.ts";
import {
  CLOSE_AUTH,
  CLOSE_FORBIDDEN,
  CLOSE_POLICY,
  CLOSE_QUOTA,
  CLOSE_REPLACED,
  CLOSE_REVOKED,
  decode_control_message,
  encode_binary_frame,
  FrameKind,
  HANDSHAKE_TIMEOUT_MS,
  MAX_CLIENTS,
  MAX_PENDING_HANDSHAKES,
  MAX_PENDING_MCP,
  MCP_ANSWER_TIMEOUT_MS,
  McpCall,
  type McpReplyMessage,
  USAGE_FLUSH_BYTES,
  validate_binary_header,
} from "./protocol.ts";

export interface RelayWorkerEnv {
  readonly MACHINE_ROOM: DurableObjectNamespace;
  readonly CORE?: CoreFetcher;
  readonly CORE_ORIGIN?: string;
  readonly RELAY_INTERNAL_TOKEN?: string;
  readonly RELAY_BROWSER_ORIGINS?: string;
}

type McpOutcome = Data.TaggedEnum<{
  Answered: { readonly reply: unknown };
  Offline: {};
  Outdated: {};
  Busy: {};
  OverQuota: {};
  Disconnected: {};
  TimedOut: {};
}>;
const McpOutcome = Data.taggedEnum<McpOutcome>();

interface PendingMcp {
  readonly forge_id: string;
  readonly answer: Deferred.Deferred<McpOutcome>;
}

const refused = (status: number, error: string) => Response.json({ error }, { status });

const mcp_response = McpOutcome.$match({
  Answered: ({ reply }) => Response.json({ reply }),
  Offline: () => refused(503, "forge offline"),
  Outdated: () => refused(501, "forge does not serve connected apps"),
  Busy: () => refused(502, "too many calls waiting"),
  OverQuota: () => refused(429, "quota exceeded"),
  Disconnected: () => refused(502, "forge disconnected"),
  TimedOut: () => refused(504, "forge did not answer"),
});

const text_bytes = (text: string) => new TextEncoder().encode(text).byteLength;

type Channels = number | Uint8Array;

interface ForgeSocket {
  readonly socket: WebSocket;
  readonly id: string;
}

interface Routes {
  readonly forge_id: string;
  readonly channels: Channels;
}

const add_channel = (channels: Channels | undefined, id: number): Channels => {
  if (channels === undefined) return id;
  const bits = typeof channels === "number" ? new Uint8Array(65536 / 8) : channels.slice();
  if (typeof channels === "number") bits[channels >> 3] |= 1 << (channels & 7);
  bits[id >> 3] |= 1 << (id & 7);
  return bits;
};

const remove_channel = (channels: Channels, id: number): Channels | undefined => {
  if (typeof channels === "number") return channels === id ? undefined : channels;
  const bits = channels.slice();
  bits[id >> 3] &= ~(1 << (id & 7));
  return bits.some(Boolean) ? bits : undefined;
};

function* channel_ids(channels: Channels) {
  if (typeof channels === "number") {
    yield channels;
    return;
  }
  for (const [byte, mask] of channels.entries()) {
    for (let remaining = mask; remaining !== 0; remaining &= remaining - 1) {
      yield byte * 8 + 31 - Math.clz32(remaining & -remaining);
    }
  }
}

const channel_close = (channel_id: number) =>
  encode_binary_frame({ kind: FrameKind.Close, channel_id, payload: new Uint8Array(0) });

interface SocketAttachment {
  readonly routes?: Routes;
  readonly conn_id: string;
  readonly account_id: string;
  readonly machine_id: string;
  readonly phase: "hello" | "challenge" | "ready";
  readonly role?: "client" | "forge";
  readonly mcp?: boolean;
  readonly cnf_pub_x?: string;
  readonly nonce?: string;
  readonly quota?: Quota;
  readonly unreported_bytes?: number;
  readonly handshake_deadline_ms?: number;
}

const spend = (quota: Quota, bytes: number): Quota =>
  Quota.$match(quota, {
    Limited: ({ remaining }) => Quota.Limited({ remaining: Math.max(0, remaining - bytes) }),
    Unlimited: () => quota,
  });

const refund = (quota: Quota, bytes: number): Quota =>
  Quota.$match(quota, {
    Limited: ({ remaining }) => Quota.Limited({ remaining: remaining + bytes }),
    Unlimited: () => quota,
  });

const covers = (quota: Quota, bytes: number): boolean =>
  Quota.$match(quota, { Limited: ({ remaining }) => bytes <= remaining, Unlimited: () => true });

const is_spent = Quota.$match({ Limited: ({ remaining }) => remaining <= 0, Unlimited: () => false });

const tightest = (held: Quota, admitted: Quota): Quota =>
  Quota.$is("Limited")(held) && Quota.$is("Limited")(admitted) && held.remaining < admitted.remaining
    ? held
    : admitted;

const wire_bytes = Quota.$match({
  Limited: ({ remaining }) => remaining,
  Unlimited: () => Number.MAX_SAFE_INTEGER,
});

const is_socket_open = (ws: WebSocket): boolean => ws.readyState !== 2 && ws.readyState !== 3;

const send_json = (ws: WebSocket, payload: unknown): void => {
  Effect.runSync(
    Effect.try(() => ws.send(JSON.stringify(payload))).pipe(
      Effect.catchAll(() => Effect.logWarning("Could not send a Relay control frame")),
    ),
  );
};

const close_socket = (socket: WebSocket, code: number, reason: string) => {
  if (socket.readyState === 3 || code === 1006) return;
  const send_status = code >= 1000 && code < 5000 && ![1004, 1005, 1015].includes(code);
  Effect.runSync(
    Effect.try(() => send_status ? socket.close(code, reason) : socket.close()).pipe(
      Effect.catchAll(() => Effect.logWarning("Could not close a Relay room socket", code)),
    ),
  );
};

export class MachineRoom implements DurableObject {
  private readonly state: DurableObjectState;
  private readonly core_cfg: CoreClientConfig;
  private pending_bytes = 0;
  private pending_account_id: string | null = null;
  private postponed_bytes = 0;
  private tally_socket: WebSocket | null = null;
  private quota: Quota | null = null;
  private in_flight_bytes = 0;
  private flush_seq = 0;
  private applied_flush_seq = 0;
  private readonly channel_owners = new Map<number, string>();
  private readonly pending_mcp = new Map<string, PendingMcp>();
  private readonly cleaned = new WeakSet<WebSocket>();
  private readonly sockets_by_id = new Map<string, WebSocket>();
  private readonly attachments = new WeakMap<WebSocket, SocketAttachment>();
  private forge_socket: ForgeSocket | null = null;
  private index_hydrated = false;

  constructor(state: DurableObjectState, env: RelayWorkerEnv) {
    this.state = state;
    this.core_cfg = {
      fetcher: env.CORE,
      core_origin: env.CORE_ORIGIN,
      internal_token: env.RELAY_INTERNAL_TOKEN,
    };
    this.state.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "DELETE" && url.pathname === "/internal/kick") {
      this.flush_usage_background();
      for (const ws of this.state.getWebSockets()) {
        this.drop_socket(ws, CLOSE_REVOKED, "machine-revoked");
      }
      this.channel_owners.clear();
      return Response.json({ kicked: true });
    }
    if (request.method === "GET" && url.pathname === "/internal/presence") {
      return Response.json(this.presence_snapshot());
    }
    if (request.method === "POST" && url.pathname === "/internal/mcp") {
      return Effect.runPromise(this.call_mcp(request).pipe(Effect.map(mcp_response)));
    }
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return Response.json({ error: "upgrade required" }, { status: 426 });
    }
    const account_id = url.searchParams.get("account") ?? "";
    const machine_id = url.searchParams.get("machine") ?? "";
    if (!account_id || !machine_id) {
      return Response.json({ error: "missing route params" }, { status: 400 });
    }
    const now = Date.now();
    let authenticated_count = 0;
    const active_pending: Array<{ readonly ws: WebSocket; readonly deadline_ms: number }> = [];
    for (const ws of this.state.getWebSockets()) {
      if (!is_socket_open(ws)) continue;
      const att = this.get_attachment(ws);
      if (att?.phase === "ready") {
        authenticated_count += 1;
        continue;
      }
      const deadline_ms = att?.handshake_deadline_ms ?? 0;
      if (deadline_ms <= now) {
        this.drop_socket(ws, CLOSE_AUTH, "handshake-timeout");
        continue;
      }
      active_pending.push({ ws, deadline_ms });
    }
    if (authenticated_count >= MAX_CLIENTS + 1) {
      return Response.json({ error: "room full" }, { status: 503 });
    }
    if (active_pending.length >= MAX_PENDING_HANDSHAKES) {
      active_pending.sort((a, b) => a.deadline_ms - b.deadline_ms);
      const evict_count = active_pending.length - MAX_PENDING_HANDSHAKES + 1;
      for (let i = 0; i < evict_count; i++) {
        const entry = active_pending[i];
        if (entry) {
          this.drop_socket(entry.ws, CLOSE_AUTH, "handshake-evicted");
        }
      }
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const deadline_ms = now + HANDSHAKE_TIMEOUT_MS;
    this.ensure_index_hydrated();
    this.state.acceptWebSocket(server);
    const attachment: SocketAttachment = {
      conn_id: crypto.randomUUID(),
      account_id,
      machine_id,
      phase: "hello",
      handshake_deadline_ms: deadline_ms,
    };
    this.save_attachment(server, attachment);
    await this.schedule_handshake_alarm(deadline_ms);
    return new Response(null, { status: 101, webSocket: client });
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    let next_deadline: number | null = null;
    for (const ws of this.state.getWebSockets()) {
      if (!is_socket_open(ws)) continue;
      const att = this.get_attachment(ws);
      if (!att) {
        this.drop_socket(ws, CLOSE_AUTH, "missing-attachment");
        continue;
      }
      if (att.phase === "ready") continue;
      const deadline_ms = att.handshake_deadline_ms ?? 0;
      if (deadline_ms <= now) {
        this.drop_socket(ws, CLOSE_AUTH, "handshake-timeout");
      } else if (next_deadline === null || deadline_ms < next_deadline) {
        next_deadline = deadline_ms;
      }
    }
    if (next_deadline !== null) {
      await this.state.storage.setAlarm(next_deadline);
    }
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (!is_socket_open(ws)) return;
    this.ensure_index_hydrated();
    const att = this.get_attachment(ws);
    if (!att) {
      this.drop_socket(ws, CLOSE_AUTH, "missing-attachment");
      return;
    }
    if (typeof message === "string") {
      await this.handle_control(ws, att, message);
      return;
    }
    if (att.phase !== "ready" || !att.role) {
      this.drop_socket(ws, CLOSE_AUTH, "unauthenticated-binary");
      return;
    }
    this.handle_binary(ws, att, message);
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    this.cleanup_socket(ws);
    close_socket(ws, code, reason);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.cleanup_socket(ws);
  }

  private async handle_control(ws: WebSocket, att: SocketAttachment, text: string): Promise<void> {
    const parsed = await Effect.runPromise(Effect.either(decode_control_message(text)));
    if (parsed._tag === "Left") {
      this.drop_socket(ws, CLOSE_POLICY, "bad-control");
      return;
    }
    const msg = parsed.right;
    if ("reply" in msg) {
      this.settle_mcp(ws, att, msg, text_bytes(text));
      return;
    }
    if ("ticket" in msg) {
      if (att.phase !== "hello") {
        this.drop_socket(ws, CLOSE_POLICY, "unexpected-hello");
        return;
      }
      if (att.handshake_deadline_ms !== undefined && Date.now() >= att.handshake_deadline_ms) {
        this.drop_socket(ws, CLOSE_AUTH, "handshake-timeout");
        return;
      }
      const admitted = await Effect.runPromise(
        Effect.either(
          admit_ticket(this.core_cfg, {
            ticket: msg.ticket,
            account_id: att.account_id,
            machine_id: att.machine_id,
          }),
        ),
      );
      if (!is_socket_open(ws)) return;
      if (admitted._tag === "Left") {
        const code = Match.value(admitted.left.status).pipe(
          Match.when(429, () => CLOSE_QUOTA),
          Match.when(403, () => CLOSE_FORBIDDEN),
          Match.orElse(() => CLOSE_AUTH),
        );
        this.drop_socket(ws, code, admitted.left.reason);
        return;
      }
      const available = spend(admitted.right.quota, this.in_flight_bytes);
      const settled = this.pending_bytes === 0 && this.in_flight_bytes === 0;
      const quota = this.quota === null || settled ? available : tightest(this.quota, available);
      this.set_quota(quota);
      const nonce = random_nonce();
      const deadline_ms = Date.now() + HANDSHAKE_TIMEOUT_MS;
      const next: SocketAttachment = {
        ...att,
        phase: "challenge",
        role: admitted.right.role,
        mcp: msg.mcp === true,
        cnf_pub_x: admitted.right.cnf_pub_x,
        quota,
        nonce,
        handshake_deadline_ms: deadline_ms,
      };
      this.save_attachment(ws, next);
      await this.schedule_handshake_alarm(deadline_ms);
      send_json(ws, { v: 1, t: "challenge", nonce, timeout_ms: HANDSHAKE_TIMEOUT_MS });
      return;
    }

    if (att.phase !== "challenge" || !att.cnf_pub_x || !att.nonce || !att.role) {
      this.drop_socket(ws, CLOSE_POLICY, "unexpected-authenticate");
      return;
    }
    if (att.handshake_deadline_ms !== undefined && Date.now() >= att.handshake_deadline_ms) {
      this.drop_socket(ws, CLOSE_AUTH, "handshake-timeout");
      return;
    }
    const verified = await Effect.runPromise(
      Effect.either(verify_ed25519(att.cnf_pub_x, msg.sig, pop_message(att.account_id, att.machine_id, att.nonce))),
    );
    if (!is_socket_open(ws)) return;
    if (verified._tag === "Left" || !verified.right) {
      this.drop_socket(ws, CLOSE_AUTH, "bad-signature");
      return;
    }
    if (att.role === "forge") {
      const replaced = this.find_forge();
      if (replaced && replaced.socket !== ws) {
        this.channel_owners.clear();
        this.drop_socket(replaced.socket, CLOSE_REPLACED, "forge-replaced");
      }
    }
    if (this.count_authenticated(ws) >= MAX_CLIENTS + 1) {
      this.drop_socket(ws, 1013, "room-full");
      return;
    }
    const quota = this.quota ?? att.quota ?? Quota.Limited({ remaining: 0 });
    const ready: SocketAttachment = {
      conn_id: att.conn_id,
      account_id: att.account_id,
      machine_id: att.machine_id,
      phase: "ready",
      role: att.role,
      mcp: att.mcp === true,
      cnf_pub_x: att.cnf_pub_x,
      quota,
    };
    this.save_attachment(ws, ready);
    this.pending_account_id = att.account_id;
    const forge_online = this.find_forge() !== null;
    send_json(ws, {
      v: 1,
      t: "ready",
      role: att.role,
      forge_online,
      quota_remaining_bytes: wire_bytes(quota),
    });
    if (att.role === "forge") {
      this.broadcast_presence(true);
    }
  }

  private call_mcp(request: Request): Effect.Effect<McpOutcome> {
    return Effect.gen(this, function* () {
      const call = yield* Effect.tryPromise(() => request.json() as Promise<unknown>).pipe(
        Effect.flatMap(Schema.decodeUnknown(McpCall)),
        Effect.orDie,
      );
      const forge = this.find_forge();
      const att = forge === null ? null : this.get_attachment(forge.socket);
      if (forge === null || att === null) return McpOutcome.Offline();
      if (att.mcp !== true) return McpOutcome.Outdated();
      if (this.pending_mcp.size >= MAX_PENDING_MCP) return McpOutcome.Busy();
      const id = crypto.randomUUID();
      const frame = JSON.stringify({ v: 1, t: "mcp", id, connection: call.connection, message: call.message });
      if (!this.record_bytes(forge.socket, att, text_bytes(frame))) return McpOutcome.OverQuota();
      const answer = yield* Deferred.make<McpOutcome>();
      this.pending_mcp.set(id, { forge_id: forge.id, answer });
      this.forward(forge.socket, frame);
      return yield* Deferred.await(answer).pipe(
        Effect.timeoutTo({
          duration: MCP_ANSWER_TIMEOUT_MS,
          onSuccess: (outcome) => outcome,
          onTimeout: () => McpOutcome.TimedOut(),
        }),
        Effect.ensuring(Effect.sync(() => this.pending_mcp.delete(id))),
      );
    });
  }

  private settle_mcp(ws: WebSocket, att: SocketAttachment, msg: McpReplyMessage, bytes: number): void {
    if (att.phase !== "ready" || att.role !== "forge") {
      this.drop_socket(ws, CLOSE_POLICY, "unexpected-mcp-reply");
      return;
    }
    const pending = this.pending_mcp.get(msg.id);
    if (pending === undefined || pending.forge_id !== att.conn_id) return;
    const outcome = this.record_bytes(ws, att, bytes) ? McpOutcome.Answered({ reply: msg.reply }) : McpOutcome.OverQuota();
    Effect.runSync(Deferred.succeed(pending.answer, outcome));
  }

  private abandon_mcp(forge_id: string): void {
    for (const pending of this.pending_mcp.values()) {
      if (pending.forge_id !== forge_id) continue;
      Effect.runSync(Deferred.succeed(pending.answer, McpOutcome.Disconnected()));
    }
  }

  private handle_binary(ws: WebSocket, att: SocketAttachment, raw: ArrayBuffer): void {
    const validated = validate_binary_header(new Uint8Array(raw));
    if (!validated.ok) {
      this.drop_socket(ws, CLOSE_POLICY, validated.reason);
      return;
    }
    const { kind, channel_id } = validated.header;
    if (!this.record_bytes(ws, att, raw.byteLength)) return;

    if (att.role === "client") {
      const forge = this.find_forge();
      if (!forge) {
        send_json(ws, { v: 1, t: "error", code: "forge_offline", message: "forge is offline" });
        return;
      }
      const owner = this.channel_owners.get(channel_id);
      if (owner !== undefined && owner !== att.conn_id) {
        this.forward(ws, channel_close(channel_id));
        return;
      }
      if (kind === FrameKind.Close) {
        this.release_channel(ws, channel_id);
      } else if (owner === undefined) {
        const forge_id = forge.id;
        const current = this.get_attachment(ws) ?? att;
        const previous = current.routes?.forge_id === forge_id ? current.routes.channels : undefined;
        const routes = { forge_id, channels: add_channel(previous, channel_id) };
        this.save_attachment(ws, { ...current, routes });
        this.channel_owners.set(channel_id, att.conn_id);
      }
      this.forward(forge.socket, raw);
      return;
    }

    const owner_id = this.channel_owners.get(channel_id);
    if (!owner_id) return;
    const target = this.find_socket(owner_id);
    if (!target) {
      this.channel_owners.delete(channel_id);
      return;
    }
    if (kind === FrameKind.Close) this.release_channel(target, channel_id);
    this.forward(target, raw);
  }

  private forward(ws: WebSocket, frame: ArrayBuffer | Uint8Array | string): void {
    Effect.runSync(
      Effect.try(() => ws.send(frame)).pipe(
        Effect.catchAll(() => Effect.sync(() => this.drop_socket(ws, 1011, "send-failed"))),
      ),
    );
  }

  private release_channel(ws: WebSocket, channel_id: number): void {
    this.channel_owners.delete(channel_id);
    const att = this.get_attachment(ws);
    if (!att?.routes) return;
    const channels = remove_channel(att.routes.channels, channel_id);
    const routes = channels === undefined ? undefined : { forge_id: att.routes.forge_id, channels };
    this.save_attachment(ws, { ...att, routes });
  }

  private record_bytes(ws: WebSocket, att: SocketAttachment, delta: number): boolean {
    this.pending_account_id = att.account_id;
    const quota = this.quota ?? att.quota ?? Quota.Limited({ remaining: 0 });
    this.quota = quota;
    if (!covers(quota, this.pending_bytes + delta)) {
      this.flush_usage_background();
      this.close_all_quota_exceeded();
      return false;
    }
    this.pending_bytes += delta;
    this.save_tally(this.find_forge()?.socket ?? ws);
    if (this.pending_bytes - this.postponed_bytes >= USAGE_FLUSH_BYTES) {
      this.flush_usage_background();
    }
    return true;
  }

  private save_tally(holder: WebSocket | null): void {
    if (this.tally_socket !== null && this.tally_socket !== holder) {
      this.write_tally(this.tally_socket, 0);
    }
    this.tally_socket = holder;
    if (holder !== null) this.write_tally(holder, this.pending_bytes);
  }

  private write_tally(ws: WebSocket, unreported_bytes: number): void {
    const att = this.get_attachment(ws);
    if (att && is_socket_open(ws) && att.unreported_bytes !== unreported_bytes) {
      this.save_attachment(ws, { ...att, unreported_bytes });
    }
  }

  private flush_usage_background(): void {
    if (!this.pending_account_id || this.pending_bytes <= 0) return;
    const account_id = this.pending_account_id;
    const delta_bytes = this.pending_bytes;
    this.pending_bytes = 0;
    this.postponed_bytes = 0;
    this.save_tally(this.tally_socket);
    this.in_flight_bytes += delta_bytes;
    const seq = ++this.flush_seq;
    if (this.quota !== null) this.set_quota(spend(this.quota, delta_bytes));
    this.state.waitUntil(
      (async () => {
        const outcome = await Effect.runPromise(report_usage(this.core_cfg, { account_id, delta_bytes }));
        this.in_flight_bytes = Math.max(0, this.in_flight_bytes - delta_bytes);
        UsageOutcome.$match(outcome, {
          Recorded: ({ quota }) => this.apply_reported_quota(seq, quota),
          Unrecorded: () => this.postpone(delta_bytes),
          Unknown: () => undefined,
        });
        if (this.quota !== null && is_spent(this.quota)) this.close_all_quota_exceeded();
      })(),
    );
  }

  private apply_reported_quota(seq: number, quota: Quota): void {
    if (seq <= this.applied_flush_seq) return;
    this.applied_flush_seq = seq;
    this.set_quota(spend(quota, this.in_flight_bytes));
  }

  private postpone(delta_bytes: number): void {
    this.pending_bytes += delta_bytes;
    this.postponed_bytes += delta_bytes;
    if (this.quota !== null) this.set_quota(refund(this.quota, delta_bytes));
    this.save_tally(this.find_forge()?.socket ?? this.tally_socket);
  }

  private set_quota(quota: Quota): void {
    this.quota = quota;
    for (const ws of this.state.getWebSockets()) {
      const att = this.get_attachment(ws);
      if (!is_socket_open(ws) || att?.quota === undefined) continue;
      if (Equal.equals(att.quota, quota)) continue;
      this.save_attachment(ws, { ...att, quota });
    }
  }

  private close_all_quota_exceeded(): void {
    for (const ws of this.state.getWebSockets()) {
      this.drop_socket(ws, CLOSE_QUOTA, "quota-exceeded");
    }
    this.channel_owners.clear();
  }

  private cleanup_socket(ws: WebSocket): void {
    if (this.cleaned.has(ws)) return;
    this.cleaned.add(ws);
    this.ensure_index_hydrated();
    const att = this.get_attachment(ws);
    this.unindex_socket(ws);
    this.flush_usage_background();
    if (!att || att.phase !== "ready") return;
    if (att.role === "forge") {
      if (this.forge_socket !== null) return;
      this.channel_owners.clear();
      this.broadcast_presence(false);
      return;
    }
    const forge = this.find_forge();
    if (!forge || !att.routes || att.routes.forge_id !== forge.id) return;
    for (const channel_id of channel_ids(att.routes.channels)) {
      const owner = this.channel_owners.get(channel_id);
      if (owner !== undefined && owner !== att.conn_id) continue;
      this.channel_owners.delete(channel_id);
      this.forward(forge.socket, channel_close(channel_id));
    }
  }

  private async schedule_handshake_alarm(deadline_ms: number): Promise<void> {
    const current_alarm = await this.state.storage.getAlarm();
    if (current_alarm === null || deadline_ms < current_alarm) {
      await this.state.storage.setAlarm(deadline_ms);
    }
  }

  private count_authenticated(exclude?: WebSocket): number {
    let count = 0;
    for (const ws of this.state.getWebSockets()) {
      if (ws === exclude || !is_socket_open(ws)) continue;
      const att = this.get_attachment(ws);
      if (att?.phase === "ready") count += 1;
    }
    return count;
  }

  private ensure_index_hydrated(): void {
    if (this.index_hydrated) return;
    this.index_hydrated = true;
    for (const ws of this.state.getWebSockets()) {
      const att = this.get_attachment(ws);
      if (!att || !is_socket_open(ws)) continue;
      this.index_socket(ws, att);
      if (!att.unreported_bytes) continue;
      this.pending_account_id = att.account_id;
      this.pending_bytes += att.unreported_bytes;
      this.tally_socket = ws;
    }
    if (!this.forge_socket) return;
    const forge_id = this.forge_socket.id;
    for (const [owner, socket] of this.sockets_by_id) {
      const routes = this.get_attachment(socket)?.routes;
      if (routes?.forge_id !== forge_id) continue;
      for (const channel of channel_ids(routes.channels)) this.channel_owners.set(channel, owner);
    }
  }

  private get_attachment(ws: WebSocket): SocketAttachment | null {
    return this.attachments.get(ws) ?? (ws.deserializeAttachment() as SocketAttachment | null);
  }

  private save_attachment(ws: WebSocket, att: SocketAttachment): void {
    ws.serializeAttachment(att);
    this.index_socket(ws, att);
  }

  private index_socket(ws: WebSocket, att: SocketAttachment): void {
    this.attachments.set(ws, att);
    this.sockets_by_id.set(att.conn_id, ws);
    if (att.phase === "ready" && att.role === "forge") {
      this.forge_socket = { socket: ws, id: att.conn_id };
    }
  }

  private unindex_socket(ws: WebSocket): void {
    const att = this.get_attachment(ws);
    this.attachments.delete(ws);
    if (att && this.sockets_by_id.get(att.conn_id) === ws) {
      this.sockets_by_id.delete(att.conn_id);
    }
    if (this.forge_socket?.socket === ws) {
      this.abandon_mcp(this.forge_socket.id);
      this.forge_socket = null;
    }
  }

  private drop_socket(ws: WebSocket, code: number, reason: string): void {
    this.unindex_socket(ws);
    close_socket(ws, code, reason);
  }

  private find_forge(): ForgeSocket | null {
    this.ensure_index_hydrated();
    return this.forge_socket;
  }

  private find_socket(conn_id: string): WebSocket | null {
    this.ensure_index_hydrated();
    return this.sockets_by_id.get(conn_id) ?? null;
  }

  private presence_snapshot(): { readonly forge_online: boolean; readonly client_count: number } {
    let forge_online = false;
    let client_count = 0;
    for (const ws of this.state.getWebSockets()) {
      const att = this.get_attachment(ws);
      if (att?.phase !== "ready") continue;
      if (att.role === "forge") forge_online = true;
      else client_count += 1;
    }
    return { forge_online, client_count };
  }

  private broadcast_presence(forge_online: boolean): void {
    for (const ws of this.state.getWebSockets()) {
      const att = this.get_attachment(ws);
      if (att?.phase === "ready" && att.role === "client") {
        send_json(ws, { v: 1, t: "presence", forge_online });
      }
    }
  }
}
