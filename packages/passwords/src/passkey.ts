import { Effect, Schema } from "effect";
import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { base64urlnopad as base64 } from "@scure/base";
import { encodeCBOR, type CBORType } from "@levischuck/tiny-cbor";
import { Invalid, Integrity, denied, invalid } from "./error.ts";
import { Passkey, fields, type Entry } from "./model.ts";
import { origin } from "./items.ts";

const web_id = Schema.String.check(
  Schema.isBetweenLength(1, 2048),
  Schema.isPattern(/^[A-Za-z0-9_-]+$/),
);
const text = Schema.String.check(Schema.isBetweenLength(1, 256));
const descriptor = Schema.Struct({ id: web_id, type: Schema.Literal("public-key") });
const extension = Schema.Struct({
  remoteDesktopClientOverride: Schema.Struct({
    origin: text,
    sameOriginWithAncestors: Schema.Boolean,
  }),
  credProps: Schema.optional(Schema.Boolean),
});
const challenge = Schema.String.check(
  Schema.isBetweenLength(1, 8192),
  Schema.isPattern(/^[A-Za-z0-9_-]+$/),
);
const create_options = Schema.Struct({
  extensions: extension,
  challenge,
  rp: Schema.Struct({ id: text, name: Schema.String }),
  user: Schema.Struct({ id: web_id, name: text }),
  pubKeyCredParams: Schema.Array(Schema.Struct({ type: Schema.String, alg: Schema.Number })),
  excludeCredentials: Schema.optional(Schema.Array(descriptor)),
  authenticatorSelection: Schema.optional(
    Schema.Struct({ authenticatorAttachment: Schema.optional(Schema.String) }),
  ),
});
const get_options = Schema.Struct({
  extensions: extension,
  challenge,
  rpId: text,
  allowCredentials: Schema.optional(Schema.Array(descriptor)),
});
export const Ceremony = Schema.TaggedUnion({
  Create: {
    site: text,
    rp: text,
    challenge,
    name: text,
    handle: web_id,
    exclude: Schema.Array(web_id),
    properties: Schema.Boolean,
  },
  Get: { site: text, rp: text, challenge, allow: Schema.Array(web_id) },
});
export type Ceremony = typeof Ceremony.Type;
export const { Create, Get } = Ceremony.cases;
export type Creation = typeof Create.Type;
export type Assertion = typeof Get.Type;
export type Credential = typeof Passkey.Type;

const bad = () => new Invalid({ message: "This website’s passkey request isn’t supported." });
const authorize = (site: string, rp: string, verify: typeof extension.Type, challenge: string) =>
  Effect.gen(function* () {
    const attested = verify.remoteDesktopClientOverride;
    const url = URL.parse(site);
    if (
      !url ||
      origin(site) !== site ||
      site !== attested.origin ||
      !attested.sameOriginWithAncestors ||
      (url.hostname !== rp && !url.hostname.endsWith("." + rp)) ||
      (rp !== "localhost" && !rp.includes("."))
    )
      return yield* denied("Passkeys require a request from the selected website.");
    const bytes = yield* Effect.try({ try: () => base64.decode(challenge), catch: bad });
    if (!bytes.length || base64.encode(bytes) !== challenge) return yield* Effect.fail(bad());
  });

export const ceremony = (site: string, operation: "create" | "get", json: string) =>
  Effect.gen(function* () {
    if (json.length > 128000) return yield* Effect.fail(bad());
    if (operation === "create") {
      const options = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(create_options))(
        json,
      ).pipe(Effect.mapError(bad));
      const { rp, user, challenge, extensions } = options;
      yield* authorize(site, rp.id, extensions, challenge);
      const handle = yield* Effect.try({ try: () => base64.decode(user.id), catch: bad });
      if (
        handle.length < 1 ||
        handle.length > 64 ||
        base64.encode(handle) !== user.id ||
        !options.pubKeyCredParams.some((alg) => alg.type === "public-key" && alg.alg === -7) ||
        options.authenticatorSelection?.authenticatorAttachment === "cross-platform"
      )
        return yield* Effect.fail(bad());
      return Create.make({
        site,
        rp: rp.id,
        challenge,
        name: user.name,
        handle: user.id,
        exclude: options.excludeCredentials?.map((item) => item.id) ?? [],
        properties: extensions.credProps ?? false,
      });
    }
    const options = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(get_options))(
      json,
    ).pipe(Effect.mapError(bad));
    yield* authorize(site, options.rpId, options.extensions, options.challenge);
    return Get.make({
      site,
      rp: options.rpId,
      challenge: options.challenge,
      allow: options.allowCredentials?.map((item) => item.id) ?? [],
    });
  });

const client_data = (request: Ceremony) =>
  utf8ToBytes(
    JSON.stringify({
      type: request._tag === "Create" ? "webauthn.create" : "webauthn.get",
      challenge: request.challenge,
      origin: request.site,
      crossOrigin: false,
    }),
  );

const authenticator_data = (request: Ceremony, synced: boolean) => {
  const flags = 0x01 | 0x04 | 0x08 | (synced ? 0x10 : 0) | (request._tag === "Create" ? 0x40 : 0);
  return concatBytes(sha256(utf8ToBytes(request.rp)), new Uint8Array([flags, 0, 0, 0, 0]));
};

const result = (id: string) => ({
  id,
  rawId: id,
  type: "public-key" as const,
  authenticatorAttachment: "platform" as const,
});
const cbor = (values: [string | number, CBORType][]) => encodeCBOR(new Map(values));

export const matches = (request: Assertion, key: Credential) =>
  key.rp === request.rp && (!request.allow.length || request.allow.includes(key.credential));

export const register = (request: Creation, existing: readonly Entry[], synced: boolean) =>
  Effect.gen(function* () {
    if (
      existing.some(
        ({ fields: { content } }) =>
          content._tag === "Passkey" &&
          content.rp === request.rp &&
          request.exclude.includes(content.credential),
      )
    )
      return yield* invalid("This account already has a passkey in Passwords.");
    return yield* Effect.tryPromise({
      try: async () => {
        const bytes = randomBytes(32);
        const id = base64.encode(bytes);
        const { secretKey } = p256.keygen();
        const point = p256.getPublicKey(secretKey, false);
        const key = cbor([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, point.slice(1, 33)],
          [-3, point.slice(33)],
        ]);
        const data = concatBytes(
          authenticator_data(request, synced),
          new Uint8Array(16),
          new Uint8Array([0, bytes.length]),
          bytes,
          key,
        );
        const attestation = cbor([
          ["fmt", "none"],
          ["attStmt", new Map()],
          ["authData", data],
        ]);
        const item = fields(
          request.rp,
          Passkey.make({
            rp: request.rp,
            username: request.name,
            credential: id,
            handle: request.handle,
            private_key: base64.encode(secretKey),
          }),
        );
        secretKey.fill(0);
        const pub = await crypto.subtle.importKey(
          "raw",
          point,
          { name: "ECDSA", namedCurve: "P-256" },
          true,
          ["verify"],
        );
        const spki = new Uint8Array(await crypto.subtle.exportKey("spki", pub));
        const response = {
          ...result(id),
          response: {
            clientDataJSON: base64.encode(client_data(request)),
            attestationObject: base64.encode(attestation),
            transports: ["internal" as const],
            authenticatorData: base64.encode(data),
            publicKeyAlgorithm: -7,
            publicKey: base64.encode(spki),
          },
          clientExtensionResults: request.properties ? { credProps: { rk: true } } : {},
        };
        return { item, response };
      },
      catch: bad,
    });
  });

export const authenticate = (request: Assertion, key: Credential, synced: boolean) =>
  Effect.gen(function* () {
    if (!matches(request, key))
      return yield* denied("This passkey doesn’t belong to the selected account and website.");
    const bytes = yield* Effect.try({ try: () => base64.decode(key.private_key), catch: bad });
    return yield* Effect.try({
      try: () => {
        const client = client_data(request);
        const data = authenticator_data(request, synced);
        const signature = p256.sign(concatBytes(data, sha256(client)), bytes, { format: "der" });
        return {
          ...result(key.credential),
          response: {
            clientDataJSON: base64.encode(client),
            authenticatorData: base64.encode(data),
            signature: base64.encode(signature),
            userHandle: key.handle,
          },
          clientExtensionResults: {},
        };
      },
      catch: () => new Integrity({ message: "Passwords couldn’t use this passkey." }),
    }).pipe(Effect.ensuring(Effect.sync(() => bytes.fill(0))));
  });
