import { Effect } from "effect";
import { base32nopad as base32 } from "@scure/base";
import { expect, it } from "vitest";
import { parse_otp, totp, otp_uri } from "../src/otp.ts";

it.each([
  ["SHA1", 20, "94287082"],
  ["SHA256", 32, "46119246"],
  ["SHA512", 64, "90693936"],
] as const)("uses RFC 6238 %s including the period boundary", (algorithm, count, expected) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const seed = base32.encode(new TextEncoder().encode("1234567890".repeat(7).slice(0, count)));
      const otp = yield* parse_otp(
        "otpauth://totp/test?secret=" + seed + "&digits=8&algorithm=" + algorithm,
      );
      expect(totp(otp, 59000)).toEqual({ code: expected, remaining: 1 });
      expect(totp(otp, 60000)?.remaining).toBe(30);
      expect(yield* parse_otp(otp_uri(otp))).toEqual(otp);
    }),
  ),
);

it("rejects HOTP, broken keys and invalid TOTP parameters", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      for (const text of [
        "abcd",
        "otpauth://hotp/a?secret=JBSWY3DPEHPK3PXP",
        "otpauth://totp/a?secret=JBSWY3DPEHPK3PXP&period=0",
      ]) {
        expect(yield* Effect.flip(parse_otp(text))).toMatchObject({ _tag: "Invalid" });
      }
    }),
  ));
