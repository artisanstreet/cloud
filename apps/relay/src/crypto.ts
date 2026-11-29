import { ed25519 } from "@noble/curves/ed25519.js";
import { base64urlnopad } from "@scure/base";
import { Data, Effect } from "effect";

export class CryptoError extends Data.TaggedError("CryptoError")<{
  readonly reason: string;
}> {}

export const random_nonce = (): string => {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64urlnopad.encode(bytes);
};

export const pop_message = (account_id: string, machine_id: string, nonce: string): Uint8Array =>
  new TextEncoder().encode(`relay-admit-v1\n${account_id}\n${machine_id}\n${nonce}`);

export const verify_ed25519 = (
  pub_b64u: string,
  sig_b64u: string,
  message: Uint8Array,
): Effect.Effect<boolean, CryptoError> =>
  Effect.try({
    try: () => {
      const pub = base64urlnopad.decode(pub_b64u);
      const sig = base64urlnopad.decode(sig_b64u);
      if (pub.length !== 32 || sig.length !== 64) return false;
      return ed25519.verify(sig, message, pub);
    },
    catch: () => new CryptoError({ reason: "malformed key or signature" }),
  });

export const constant_time_equal = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
};
