import { describe, expect, it } from "vitest";
import { Effect } from "effect";
import { ed25519 } from "@noble/curves/ed25519.js";
import { base64urlnopad } from "@scure/base";
import { decode_binary_frame, encode_binary_frame, FrameKind } from "../src/protocol.ts";
import { pop_message, random_nonce, verify_ed25519 } from "../src/crypto.ts";

describe("relay binary protocol", () => {
  it("round-trips binary frames without copying bloat", () => {
    const payload = new Uint8Array([1, 2, 3, 4, 5, 250, 255]);
    const encoded = encode_binary_frame({ kind: FrameKind.Noise, channel_id: 42, payload });
    expect(encoded.byteLength).toBe(4 + payload.byteLength);
    const decoded = Effect.runSync(decode_binary_frame(encoded));
    expect(decoded.kind).toBe(FrameKind.Noise);
    expect(decoded.channel_id).toBe(42);
    expect(Array.from(decoded.payload)).toEqual(Array.from(payload));
  });

  it("rejects reserved channel 0 and unknown kinds", () => {
    const bad_channel = new Uint8Array([1, FrameKind.Noise, 0, 0, 9]);
    const bad_kind = new Uint8Array([1, 0x7f, 0, 1, 9]);
    expect(Effect.runSync(Effect.either(decode_binary_frame(bad_channel)))._tag).toBe("Left");
    expect(Effect.runSync(Effect.either(decode_binary_frame(bad_kind)))._tag).toBe("Left");
  });

  it("verifies Ed25519 proof-of-possession against the challenge nonce", () => {
    const priv = ed25519.utils.randomSecretKey();
    const pub = ed25519.getPublicKey(priv);
    const nonce = random_nonce();
    const msg = pop_message("acct_01TEST", "mch_01TEST", nonce);
    const sig = ed25519.sign(msg, priv);
    const ok = Effect.runSync(verify_ed25519(base64urlnopad.encode(pub), base64urlnopad.encode(sig), msg));
    expect(ok).toBe(true);
    const wrong = Effect.runSync(
      verify_ed25519(base64urlnopad.encode(pub), base64urlnopad.encode(sig), pop_message("acct_OTHER", "mch_01TEST", nonce)),
    );
    expect(wrong).toBe(false);
  });
});
