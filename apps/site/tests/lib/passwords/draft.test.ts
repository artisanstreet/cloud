import { Effect } from "effect";
import { expect, it } from "vitest";
import { draft, to_fields } from "../../../src/lib/passwords/draft.ts";

it("preserves a custom time-based login and normalizes the website and tags when edited", async () => {
  const original = {
    ...draft("Login", undefined, null),
    website: "example.test/login",
    username: "casey",
    otp: "otpauth://totp/Test?secret=JBSWY3DPEHPK3PXP&algorithm=SHA512&digits=8&period=60",
    tags: "Work, , Mail, Work",
  };
  const saved = await Effect.runPromise(to_fields(original));
  expect(saved).toMatchObject({
    title: "example.test",
    tags: ["Work", "Mail"],
    content: {
      website: "https://example.test/login",
      otp: { algorithm: "SHA512", digits: 8, period: 60 },
    },
  });
  const edited = draft("Login", saved, "https://other.example/");
  expect(await Effect.runPromise(to_fields(edited, saved))).toEqual(saved);
});

it("prevents credentials from following a non-web or embedded-credential URL into a vault", async () => {
  for (const website of [
    "https://person@example.test",
    "file:///tmp/example",
    "http://insecure.example",
  ]) {
    const value = { ...draft("Login", undefined, null), website, username: "casey" };
    const failure = await Effect.runPromise(Effect.flip(to_fields(value)));
    expect(failure.message).toContain("HTTPS");
  }
});
