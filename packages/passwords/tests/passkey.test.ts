import { Effect } from "effect";
import { expect, it } from "vitest";
import { verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import { base64urlnopad as base64 } from "@scure/base";
import { ceremony, register, authenticate, matches, Get } from "../src/passkey.ts";
import { new_entry } from "../src/items.ts";

const site = "https://account.example.org";
const rp = "example.org";
const challenge = base64.encode(crypto.getRandomValues(new Uint8Array(32)));
const options = {
  extensions: {
    remoteDesktopClientOverride: { origin: site, sameOriginWithAncestors: true },
    credProps: true,
  },
  challenge,
  rp: { id: rp, name: "Example" },
  user: { id: "AQID", name: "casey" },
  pubKeyCredParams: [{ alg: -7, type: "public-key" }],
};

it("registers and authenticates with an independent WebAuthn relying party", async () => {
  const request = await Effect.runPromise(ceremony(site, "create", JSON.stringify(options)));
  if (request._tag !== "Create") throw new Error();
  const { item, response } = await Effect.runPromise(register(request, [], true));
  if (item.content._tag !== "Passkey") throw new Error();
  const registration = await verifyRegistrationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: site,
    expectedRPID: rp,
    requireUserVerification: true,
  });
  expect(registration.verified).toBe(true);
  expect(registration.registrationInfo?.credentialBackedUp).toBe(true);
  const credential = registration.registrationInfo!.credential;
  const authentication = Get.make({
    site,
    rp,
    challenge: base64.encode(crypto.getRandomValues(new Uint8Array(32))),
    allow: [credential.id],
  });
  const signed = await Effect.runPromise(authenticate(authentication, item.content, true));
  const checked = await verifyAuthenticationResponse({
    response: signed,
    expectedChallenge: authentication.challenge,
    expectedOrigin: site,
    expectedRPID: rp,
    credential,
    requireUserVerification: true,
  });
  expect(checked.verified).toBe(true);
  expect(matches({ ...authentication, allow: ["AAAA"] }, item.content)).toBe(false);
  const entry = await Effect.runPromise(new_entry(item, 0));
  expect(
    (
      await Effect.runPromise(
        Effect.flip(register({ ...request, exclude: [credential.id] }, [entry], true)),
      )
    ).message,
  ).toContain("already");
});

it("requires the selected site, a browser-provided same-origin context and a matching relying party", async () => {
  for (const input of [
    { ...options, extensions: {} },
    { ...options, rp: { id: "other.org", name: "Example" } },
    {
      ...options,
      extensions: { remoteDesktopClientOverride: { origin: site, sameOriginWithAncestors: false } },
    },
    {
      ...options,
      extensions: {
        remoteDesktopClientOverride: {
          origin: "https://other.example.org",
          sameOriginWithAncestors: true,
        },
      },
    },
  ]) {
    const failure = await Effect.runPromise(
      Effect.flip(ceremony(site, "create", JSON.stringify(input))),
    );
    expect(failure.message).toMatch(/website/);
  }
});
