import { createHash, hkdfSync, webcrypto } from "node:crypto";
import { Effect, Redacted } from "effect";
import { expect, it } from "vitest";
import { create_identity } from "../src/crypto.ts";
import { create_vault } from "../src/envelope.ts";
import { describe_access, transcript } from "../src/protocol.ts";

const { subtle } = webcrypto;
const bytes = (value: string) => Buffer.from(value, "base64url");
const suite = "artisan-passwords-v1";
const context = (purpose: string) => Buffer.from(suite + "/" + purpose);

const open = (key: ArrayBuffer, purpose: string, value: string) =>
  Effect.promise(async () => {
    const body = bytes(value);
    const secret = await subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]);
    return subtle.decrypt(
      { name: "AES-GCM", iv: body.subarray(0, 12), additionalData: context(purpose) },
      secret,
      body.subarray(12),
    );
  });

it("validates the revision and opens both layers with the independent OpenSSL implementation", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const user = yield* create_identity;
      const { packet, vault } = yield* create_vault(user, "Interoperability", 123);
      const sender = yield* Effect.promise(() =>
        subtle.importKey("raw-public", bytes(user.profile.signer), "ML-DSA-87", false, ["verify"]),
      );
      const verify = (purpose: string, message: string, signature: string) =>
        Effect.promise(() =>
          subtle.verify(
            { name: "ML-DSA-87", context: context(purpose) },
            sender,
            bytes(signature),
            Buffer.from(message),
          ),
        );
      const access = describe_access(packet.access);
      expect(yield* verify("access", access, packet.certificate)).toBe(true);
      expect(yield* verify("revision", transcript(packet), packet.signature)).toBe(true);
      expect(yield* verify("delete", transcript(packet), packet.signature)).toBe(false);
      const seed = hkdfSync("sha512", Redacted.value(user.seed), suite, "identity/kem", 64);
      const key = yield* Effect.promise(() =>
        subtle.importKey("raw-seed", seed, "ML-KEM-1024", false, ["decapsulateBits"]),
      );
      const box = packet.keys[0]!;
      const shared = yield* Effect.promise(() =>
        subtle.decapsulateBits("ML-KEM-1024", key, bytes(box.encapsulation)),
      );
      const purpose =
        "vault/" + createHash("sha256").update(access).digest("base64url") + "/" + packet.revision;
      const binding = purpose + "/" + user.profile.id;
      const info = JSON.stringify(["wrap", binding, user.profile.kem, box.encapsulation]);
      const binding_hash = createHash("sha512").update(info).digest("base64url");
      const wrap = hkdfSync("sha512", Buffer.from(shared), suite, "wrap/" + binding_hash, 32);
      const secret = yield* open(wrap, binding, box.body);
      const plain = yield* open(secret, purpose, packet.ciphertext);
      expect(Buffer.from(plain).toString()).toEqual(JSON.stringify(vault));
    }),
  ));
