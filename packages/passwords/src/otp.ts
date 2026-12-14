import { hmac } from "@noble/hashes/hmac.js";
import { sha1 } from "@noble/hashes/legacy.js";
import { sha256, sha512 } from "@noble/hashes/sha2.js";
import { base32nopad as base32 } from "@scure/base";
import { Effect, Option } from "effect";
import { Invalid, decode, invalid } from "./error.ts";
import { Otp } from "./model.ts";

const malformed = "Enter a Base32 setup key or an otpauth TOTP link.";
export const parse_otp = (input: string) =>
  Effect.gen(function* () {
    const uri = URL.parse(input.trim());
    if (uri && (uri.protocol !== "otpauth:" || uri.hostname !== "totp"))
      return yield* invalid(malformed);
    const params = uri?.searchParams;
    const seed = (params ? (params.get("secret") ?? "") : input)
      .toUpperCase()
      .replace(/[\s-]/g, "")
      .replace(/=+$/, "");
    const bytes = yield* Effect.try({
      try: () => base32.decode(seed),
      catch: () => new Invalid({ message: malformed }),
    });
    if (bytes.length < 10 || bytes.length > 128) return yield* invalid(malformed);
    return yield* decode(
      Otp,
      {
        seed,
        digits: Number(params?.get("digits") ?? "6"),
        period: Number(params?.get("period") ?? "30"),
        algorithm: (params?.get("algorithm") ?? "SHA1").toUpperCase(),
      },
      "Use SHA1, SHA256 or SHA512 with 6–8 digits and a period of 5–300 seconds.",
    );
  });

export const otp_uri = (otp: Otp) =>
  "otpauth://totp/Artisan?" +
  new URLSearchParams({
    secret: otp.seed,
    algorithm: otp.algorithm,
    digits: String(otp.digits),
    period: String(otp.period),
  });

export const seed_bytes = (otp: Otp) => base32.decode(otp.seed);

export const totp = (otp: Otp, ms: number) => {
  const hash = { SHA1: sha1, SHA256: sha256, SHA512: sha512 }[otp.algorithm];
  const bytes = new Uint8Array(8);
  const seconds = Math.floor(ms / 1000);
  new DataView(bytes.buffer).setBigUint64(0, BigInt(Math.floor(seconds / otp.period)));
  const secret = Option.getOrNull(Option.liftThrowable(base32.decode)(otp.seed));
  if (!secret) return null;
  const digest = hmac(hash, secret, bytes);
  const offset = digest[digest.length - 1]! & 15;
  const value = new DataView(digest.buffer, digest.byteOffset).getUint32(offset) & 0x7fffffff;
  return {
    code: String(value % 10 ** otp.digits).padStart(otp.digits, "0"),
    remaining: otp.period - (seconds % otp.period),
  };
};
