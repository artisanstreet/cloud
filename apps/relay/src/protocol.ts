import { Data, Effect, Match, Schema } from "effect";

export const FRAME_VERSION = 1;
export const HEADER_BYTES = 4;
export const MAX_FRAME_BYTES = 262_144;
export const USAGE_FLUSH_BYTES = 10 * 1024 * 1024;
export const MAX_CLIENTS = 64;
export const MAX_PENDING_HANDSHAKES = 16;
export const HANDSHAKE_TIMEOUT_MS = 15_000;
export const MCP_ANSWER_TIMEOUT_MS = 55_000;
export const MAX_PENDING_MCP = 64;

export const CLOSE_AUTH = 4401;
export const CLOSE_FORBIDDEN = 4403;
export const CLOSE_POLICY = 4408;
export const CLOSE_QUOTA = 4429;
export const CLOSE_REPLACED = 4001;
export const CLOSE_REVOKED = 4002;

export const FrameKind = {
  Noise: 0x01,
  Open: 0x02,
  Close: 0x03,
} as const;

export type FrameKindValue = (typeof FrameKind)[keyof typeof FrameKind];

export interface BinaryFrameHeader {
  readonly kind: FrameKindValue;
  readonly channel_id: number;
}

export type BinaryHeaderResult =
  | { readonly ok: true; readonly header: BinaryFrameHeader }
  | { readonly ok: false; readonly reason: string };

export const validate_binary_header = (raw: Uint8Array): BinaryHeaderResult => {
  const len = raw.byteLength;
  if (len < HEADER_BYTES) {
    return { ok: false, reason: "frame shorter than 4-byte header" };
  }
  if (len > MAX_FRAME_BYTES) {
    return { ok: false, reason: "frame exceeds maximum size" };
  }
  if (raw[0] !== FRAME_VERSION) {
    return { ok: false, reason: "unsupported frame version" };
  }
  const raw_kind = raw[1];
  let kind: FrameKindValue;
  if (raw_kind === FrameKind.Noise) {
    kind = FrameKind.Noise;
  } else if (raw_kind === FrameKind.Open) {
    kind = FrameKind.Open;
  } else if (raw_kind === FrameKind.Close) {
    kind = FrameKind.Close;
  } else {
    return { ok: false, reason: "unknown frame kind" };
  }
  const channel_id = ((raw[2] ?? 0) << 8) | (raw[3] ?? 0);
  if (channel_id === 0) {
    return { ok: false, reason: "channel_id 0 is reserved" };
  }
  return { ok: true, header: { kind, channel_id } };
};

export interface BinaryFrame {
  readonly kind: FrameKindValue;
  readonly channel_id: number;
  readonly payload: Uint8Array;
}

export class FrameDecodeError extends Data.TaggedError("FrameDecodeError")<{
  readonly reason: string;
}> {}

export const decode_binary_frame = (raw: Uint8Array): Effect.Effect<BinaryFrame, FrameDecodeError> => {
  if (raw.byteLength < HEADER_BYTES) {
    return Effect.fail(new FrameDecodeError({ reason: "frame shorter than 4-byte header" }));
  }
  if (raw.byteLength > MAX_FRAME_BYTES) {
    return Effect.fail(new FrameDecodeError({ reason: "frame exceeds maximum size" }));
  }
  const version = raw[0];
  if (version !== FRAME_VERSION) {
    return Effect.fail(new FrameDecodeError({ reason: "unsupported frame version" }));
  }
  const raw_kind = raw[1];
  const kind = Match.value(raw_kind).pipe(
    Match.when(FrameKind.Noise, () => FrameKind.Noise),
    Match.when(FrameKind.Open, () => FrameKind.Open),
    Match.when(FrameKind.Close, () => FrameKind.Close),
    Match.orElse(() => null),
  );
  if (kind === null) {
    return Effect.fail(new FrameDecodeError({ reason: "unknown frame kind" }));
  }
  const channel_id = ((raw[2] ?? 0) << 8) | (raw[3] ?? 0);
  if (channel_id === 0) {
    return Effect.fail(new FrameDecodeError({ reason: "channel_id 0 is reserved" }));
  }
  return Effect.succeed({
    kind,
    channel_id,
    payload: raw.subarray(HEADER_BYTES),
  });
};

export const encode_binary_frame = (frame: BinaryFrame): Uint8Array => {
  const out = new Uint8Array(HEADER_BYTES + frame.payload.byteLength);
  out[0] = FRAME_VERSION;
  out[1] = frame.kind;
  out[2] = (frame.channel_id >> 8) & 0xff;
  out[3] = frame.channel_id & 0xff;
  out.set(frame.payload, HEADER_BYTES);
  return out;
};

export const HelloMessage = Schema.Struct({
  v: Schema.Literal(1),
  ticket: Schema.String.pipe(Schema.minLength(10), Schema.maxLength(256)),
  mcp: Schema.optional(Schema.Boolean),
});

export const AuthenticateMessage = Schema.Struct({
  v: Schema.Literal(1),
  t: Schema.Literal("authenticate"),
  sig: Schema.String.pipe(Schema.minLength(64), Schema.maxLength(128)),
});

export const McpReplyMessage = Schema.Struct({
  v: Schema.Literal(1),
  t: Schema.Literal("mcp_reply"),
  id: Schema.String.pipe(Schema.minLength(1), Schema.maxLength(64)),
  reply: Schema.Unknown,
});
export type McpReplyMessage = typeof McpReplyMessage.Type;

export const ControlMessage = Schema.Union(HelloMessage, AuthenticateMessage, McpReplyMessage);
export type ControlMessage = typeof ControlMessage.Type;

export const McpCall = Schema.Struct({
  connection: Schema.String.pipe(Schema.minLength(1), Schema.maxLength(64)),
  message: Schema.Unknown,
});

export const decode_control_message = (text: string) =>
  Effect.try({
    try: () => JSON.parse(text) as unknown,
    catch: () => new FrameDecodeError({ reason: "invalid json" }),
  }).pipe(
    Effect.flatMap((raw) =>
      Schema.decodeUnknown(ControlMessage)(raw).pipe(
        Effect.mapError(() => new FrameDecodeError({ reason: "invalid control message" })),
      ),
    ),
  );
