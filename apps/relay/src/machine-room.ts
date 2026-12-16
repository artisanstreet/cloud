import { Effect, Match } from "effect";
import { admit_ticket, report_usage, type CoreClientConfig, type CoreFetcher } from "./admit.ts";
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
  MAX_CLIENTS,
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

interface SocketAttachment {
  readonly conn_id: string;
  readonly account_id: string;
  readonly machine_id: string;
  readonly phase: "hello" | "challenge" | "ready";
  readonly role?: "client" | "forge";
  readonly cnf_pub_x?: string;
  readonly nonce?: string;
  readonly quota_remaining_bytes?: number;
}

const send_json = (ws: WebSocket, payload: unknown): void => {
  try {
    ws.send(JSON.stringify(payload));
  } catch {
  }
};

const close_quietly = (ws: WebSocket, code: number, reason: string): void => {
  try {
    ws.close(code, reason);
  } catch {
  }
};

export class MachineRoom implements DurableObject {
  private readonly state: DurableObjectState;
  private readonly core_cfg: CoreClientConfig;
  private pending_bytes = 0;
  private pending_account_id: string | null = null;
  private readonly channel_owners = new Map<number, string>();
  private next_forge_channel = 1;
  private readonly sockets_by_id = new Map<string, WebSocket>();
  private readonly attachments = new WeakMap<WebSocket, SocketAttachment>();
  private forge_socket: WebSocket | null = null;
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
        this.unindex_socket(ws);
        close_quietly(ws, CLOSE_REVOKED, "machine-revoked");
      }
      this.sockets_by_id.clear();
      this.forge_socket = null;
      this.index_hydrated = true;
      this.channel_owners.clear();
      return Response.json({ kicked: true });
    }
    if (request.method === "GET" && url.pathname === "/internal/presence") {
      return Response.json(this.presence_snapshot());
    }
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return Response.json({ error: "upgrade required" }, { status: 426 });
    }
    const account_id = url.searchParams.get("account") ?? "";
    const machine_id = url.searchParams.get("machine") ?? "";
    if (!account_id || !machine_id) {
      return Response.json({ error: "missing route params" }, { status: 400 });
    }
    if (this.state.getWebSockets().length >= MAX_CLIENTS + 1) {
      return Response.json({ error: "room full" }, { status: 503 });
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ensure_index_hydrated();
    this.state.acceptWebSocket(server);
    const attachment: SocketAttachment = {
      conn_id: crypto.randomUUID(),
      account_id,
      machine_id,
      phase: "hello",
    };
    server.serializeAttachment(attachment);
    this.set_attachment(server, attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    this.ensure_index_hydrated();
    const att = this.get_attachment(ws);
    if (!att) {
      this.unindex_socket(ws);
      close_quietly(ws, CLOSE_AUTH, "missing-attachment");
      return;
    }
    if (typeof message === "string") {
      await this.handle_control(ws, att, message);
      return;
    }
    if (att.phase !== "ready" || !att.role) {
      this.unindex_socket(ws, att);
      close_quietly(ws, CLOSE_AUTH, "unauthenticated-binary");
      return;
    }
    this.handle_binary(ws, att, message);
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    this.cleanup_socket(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.cleanup_socket(ws);
  }

  private async handle_control(ws: WebSocket, att: SocketAttachment, text: string): Promise<void> {
    const parsed = await Effect.runPromise(Effect.either(decode_control_message(text)));
    if (parsed._tag === "Left") {
      this.unindex_socket(ws, att);
      close_quietly(ws, CLOSE_POLICY, "bad-control");
      return;
    }
    const msg = parsed.right;
    if ("ticket" in msg) {
      if (att.phase !== "hello") {
        this.unindex_socket(ws, att);
        close_quietly(ws, CLOSE_POLICY, "unexpected-hello");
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
      if (admitted._tag === "Left") {
        const code = Match.value(admitted.left.status).pipe(
          Match.when(429, () => CLOSE_QUOTA),
          Match.when(403, () => CLOSE_FORBIDDEN),
          Match.orElse(() => CLOSE_AUTH),
        );
        this.unindex_socket(ws, att);
        close_quietly(ws, code, admitted.left.reason);
        return;
      }
      const nonce = random_nonce();
      const next: SocketAttachment = {
        ...att,
        phase: "challenge",
        role: admitted.right.role,
        cnf_pub_x: admitted.right.cnf_pub_x,
        quota_remaining_bytes: admitted.right.quota_remaining_bytes,
        nonce,
      };
      ws.serializeAttachment(next);
      this.set_attachment(ws, next);
      send_json(ws, { v: 1, t: "challenge", nonce, timeout_ms: 15_000 });
      return;
    }

    if (att.phase !== "challenge" || !att.cnf_pub_x || !att.nonce || !att.role) {
      this.unindex_socket(ws, att);
      close_quietly(ws, CLOSE_POLICY, "unexpected-authenticate");
      return;
    }
    const verified = await Effect.runPromise(
      Effect.either(verify_ed25519(att.cnf_pub_x, msg.sig, pop_message(att.account_id, att.machine_id, att.nonce))),
    );
    if (verified._tag === "Left" || !verified.right) {
      this.unindex_socket(ws, att);
      close_quietly(ws, CLOSE_AUTH, "bad-signature");
      return;
    }
    if (att.role === "forge") {
      this.ensure_index_hydrated();
      if (this.forge_socket && this.forge_socket !== ws) {
        const prev_forge = this.forge_socket;
        this.unindex_socket(prev_forge);
        close_quietly(prev_forge, CLOSE_REPLACED, "forge-replaced");
      }
    }
    const ready: SocketAttachment = {
      conn_id: att.conn_id,
      account_id: att.account_id,
      machine_id: att.machine_id,
      phase: "ready",
      role: att.role,
      cnf_pub_x: att.cnf_pub_x,
      quota_remaining_bytes: att.quota_remaining_bytes,
    };
    ws.serializeAttachment(ready);
    this.set_attachment(ws, ready);
    this.pending_account_id = att.account_id;
    const forge_online = this.find_forge() !== null;
    send_json(ws, {
      v: 1,
      t: "ready",
      role: att.role,
      forge_online,
      quota_remaining_bytes: att.quota_remaining_bytes ?? 0,
    });
    if (att.role === "forge") {
      this.broadcast_presence(true);
    }
  }

  private handle_binary(ws: WebSocket, att: SocketAttachment, raw: ArrayBuffer | Uint8Array): void {
    const view = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    const validated = validate_binary_header(view);
    if (!validated.ok) {
      this.unindex_socket(ws, att);
      close_quietly(ws, CLOSE_POLICY, validated.reason);
      return;
    }
    const { kind, channel_id } = validated.header;
    this.record_bytes(att.account_id, view.byteLength, att.quota_remaining_bytes ?? 0, ws);

    if (att.role === "client") {
      const forge = this.find_forge();
      if (!forge) {
        send_json(ws, { v: 1, t: "error", code: "forge_offline", message: "forge is offline" });
        return;
      }
      if (kind === FrameKind.Open) {
        this.channel_owners.set(channel_id, att.conn_id);
      } else if (this.channel_owners.get(channel_id) !== att.conn_id) {
        this.channel_owners.set(channel_id, att.conn_id);
      }
      if (kind === FrameKind.Close) {
        this.channel_owners.delete(channel_id);
      }
      try {
        forge.send(raw);
      } catch {
        this.unindex_socket(forge);
        close_quietly(forge, 1011, "send-failed");
      }
      return;
    }

    const owner_id = this.channel_owners.get(channel_id);
    if (!owner_id) return;
    const target = this.find_socket(owner_id);
    if (!target) {
      this.channel_owners.delete(channel_id);
      return;
    }
    if (kind === FrameKind.Close) {
      this.channel_owners.delete(channel_id);
    }
    try {
      target.send(raw);
    } catch {
      this.unindex_socket(target);
      close_quietly(target, 1011, "send-failed");
    }
  }

  private record_bytes(account_id: string, delta: number, quota_remaining: number, ws: WebSocket): void {
    this.pending_account_id = account_id;
    this.pending_bytes += delta;
    if (quota_remaining > 0 && this.pending_bytes > quota_remaining) {
      this.flush_usage_background();
      this.unindex_socket(ws);
      close_quietly(ws, CLOSE_QUOTA, "quota-exceeded");
      return;
    }
    if (this.pending_bytes >= USAGE_FLUSH_BYTES) {
      this.flush_usage_background();
    }
  }

  private flush_usage_background(): void {
    if (!this.pending_account_id || this.pending_bytes <= 0) return;
    const account_id = this.pending_account_id;
    const delta_bytes = this.pending_bytes;
    this.pending_bytes = 0;
    this.state.waitUntil(Effect.runPromise(report_usage(this.core_cfg, { account_id, delta_bytes })));
  }

  private cleanup_socket(ws: WebSocket): void {
    this.ensure_index_hydrated();
    const att = this.attachments.get(ws) ?? (ws.deserializeAttachment() as SocketAttachment | null);
    this.unindex_socket(ws, att);
    this.flush_usage_background();
    if (!att) return;
    if (att.role === "forge") {
      if (this.forge_socket === null) {
        this.channel_owners.clear();
        this.broadcast_presence(false);
      }
      return;
    }
    const forge = this.find_forge();
    for (const [channel_id, owner_id] of this.channel_owners.entries()) {
      if (owner_id !== att.conn_id) continue;
      this.channel_owners.delete(channel_id);
      if (forge) {
        try {
          forge.send(encode_binary_frame({ kind: FrameKind.Close, channel_id, payload: new Uint8Array(0) }));
        } catch {
        }
      }
    }
  }

  private ensure_index_hydrated(): void {
    if (this.index_hydrated) return;
    this.index_hydrated = true;
    this.sockets_by_id.clear();
    this.forge_socket = null;
    for (const ws of this.state.getWebSockets()) {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (!att) continue;
      this.set_attachment(ws, att);
    }
  }

  private get_attachment(ws: WebSocket): SocketAttachment | null {
    const cached = this.attachments.get(ws);
    if (cached !== undefined) return cached;
    const att = ws.deserializeAttachment() as SocketAttachment | null;
    if (att) {
      this.set_attachment(ws, att);
    }
    return att;
  }

  private set_attachment(ws: WebSocket, att: SocketAttachment): void {
    this.attachments.set(ws, att);
    this.sockets_by_id.set(att.conn_id, ws);
    if (att.phase === "ready" && att.role === "forge") {
      this.forge_socket = ws;
    }
  }

  private unindex_socket(ws: WebSocket, att?: SocketAttachment | null): void {
    const resolved = att ?? this.attachments.get(ws) ?? null;
    this.attachments.delete(ws);
    if (resolved && this.sockets_by_id.get(resolved.conn_id) === ws) {
      this.sockets_by_id.delete(resolved.conn_id);
    }
    if (this.forge_socket === ws) {
      this.forge_socket = null;
    }
  }

  private find_forge(): WebSocket | null {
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
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (att?.phase !== "ready") continue;
      if (att.role === "forge") forge_online = true;
      else client_count += 1;
    }
    return { forge_online, client_count };
  }

  private broadcast_presence(forge_online: boolean): void {
    for (const ws of this.state.getWebSockets()) {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (att?.phase === "ready" && att.role === "client") {
        send_json(ws, { v: 1, t: "presence", forge_online });
      }
    }
  }
}
