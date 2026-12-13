import { identity_id, suite, context, valid_signature } from "./protocol.ts";
export { identity_id, suite, digest } from "./protocol.ts";
import { gcm } from "@noble/ciphers/aes.js";
import { argon2idAsync as argon2id } from "@noble/hashes/argon2.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256, sha512 } from "@noble/hashes/sha2.js";
import {
  concatBytes as concat,
  randomBytes as random,
  utf8ToBytes as utf8,
} from "@noble/hashes/utils.js";
import { ml_dsa87 as dsa } from "@noble/post-quantum/ml-dsa.js";
import { ml_kem1024 as kem } from "@noble/post-quantum/ml-kem.js";
import { base32nopad as base32, base64urlnopad as base64 } from "@scure/base";
import { Effect, Redacted, Schema } from "effect";
import { Integrity, Invalid, Unavailable, integrity, invalid } from "./error.ts";

export const key = Effect.sync(() => random(32));
export const token = Effect.map(key, base64.encode);
export const id = Effect.sync(() => crypto.randomUUID());
export const fingerprint = Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_-]{43}$/));
export const encoded = (min: number, max: number) =>
  Schema.String.check(Schema.isBetweenLength(min, max), Schema.isPattern(/^[a-zA-Z0-9_-]+$/));
export const Public = Schema.Struct({
  id: fingerprint,
  kem: encoded(2091, 2091),
  signer: encoded(3456, 3456),
});
export type Public = typeof Public.Type;
export type Identity = {
  readonly profile: Public;
  readonly seed: Redacted.Redacted<Uint8Array>;
  readonly decryption: Redacted.Redacted<Uint8Array>;
  readonly signing: Redacted.Redacted<Uint8Array>;
};

const derive = (input: Uint8Array, purpose: string, length = 32) =>
  hkdf(sha512, input, utf8(suite), utf8(purpose), length);

export const device_proof = (user: Identity, device: string) =>
  base64.encode(derive(Redacted.value(user.seed), "device/request/" + device));

export const identity = (seed: Uint8Array): Identity => {
  const encryption = kem.keygen(derive(seed, "identity/kem", 64));
  const signature = dsa.keygen(derive(seed, "identity/signature"));
  const keys = {
    kem: base64.encode(encryption.publicKey),
    signer: base64.encode(signature.publicKey),
  };
  return {
    profile: { ...keys, id: identity_id(keys) },
    seed: Redacted.make(seed),
    decryption: Redacted.make(encryption.secretKey),
    signing: Redacted.make(signature.secretKey),
  };
};

export const forget_identity = (user: Identity) => {
  for (const secret of [user.decryption, user.signing, user.seed]) Redacted.value(secret).fill(0);
};

export const create_identity = Effect.map(key, identity);
export const recovery_code = (user: Identity) => {
  const bytes = Redacted.value(user.seed);
  return (
    "AST1-" +
    base32
      .encode(concat(bytes, sha256(bytes).subarray(0, 3)))
      .match(/.{4}/g)
      ?.join("-")
  );
};

export const recover = (code: string) =>
  Effect.gen(function* () {
    const compact = code.toUpperCase().replace(/[-\s]/g, "");
    const error = "Check all 14 groups of the recovery key.";
    if (!/^AST1[A-Z2-7]{56}$/.test(compact)) return yield* invalid(error);
    const bytes = yield* Effect.try({
      try: () => base32.decode(compact.slice(4)),
      catch: () => new Invalid({ message: error }),
    });
    const seed = bytes.slice(0, 32);
    if (
      !sha256(seed)
        .slice(0, 3)
        .every((n, i) => n === bytes[i + 32])
    )
      return yield* invalid(error);
    return identity(seed);
  });

const crypto_error = () =>
  new Integrity({ message: "Passwords couldn’t verify the encrypted data." });
export const encrypt = (secret: Uint8Array, purpose: string, plaintext: Uint8Array) =>
  Effect.try({
    try: () => {
      const nonce = random(12);
      return base64.encode(concat(nonce, gcm(secret, nonce, context(purpose)).encrypt(plaintext)));
    },
    catch: crypto_error,
  });

export const decrypt = (secret: Uint8Array, purpose: string, packet: string) =>
  Effect.try({
    try: () => {
      const bytes = base64.decode(packet);
      return gcm(secret, bytes.subarray(0, 12), context(purpose)).decrypt(bytes.subarray(12));
    },
    catch: crypto_error,
  });

export const sign = (user: Identity, purpose: string, text: string) =>
  Effect.try({
    try: () =>
      base64.encode(
        dsa.sign(utf8(text), Redacted.value(user.signing), { context: context(purpose) }),
      ),
    catch: crypto_error,
  });

export const verify = (profile: Public, purpose: string, text: string, signature: string) =>
  Effect.gen(function* () {
    const valid = yield* Effect.try({
      try: () => valid_signature(profile, purpose, text, signature),
      catch: crypto_error,
    });
    if (!valid) return yield* integrity();
  });

export const Box = Schema.Struct({
  encapsulation: encoded(2091, 2091),
  body: encoded(38, 16000000),
});
export type Box = typeof Box.Type;

const wrapping_info = (purpose: string, recipient: string, encapsulation: string) =>
  JSON.stringify(["wrap", purpose, recipient, encapsulation]);
const compact_info = (info: string) => "wrap/" + base64.encode(sha512(utf8(info)));

export const wrap = (recipient: string, purpose: string, data: Uint8Array) =>
  Effect.gen(function* () {
    const { cipherText: ciphertext, sharedSecret: shared } = yield* Effect.try({
      try: () => kem.encapsulate(base64.decode(recipient)),
      catch: crypto_error,
    });
    const encapsulation = base64.encode(ciphertext);
    const k = derive(shared, compact_info(wrapping_info(purpose, recipient, encapsulation)));
    shared.fill(0);
    const body = yield* encrypt(k, purpose, data).pipe(
      Effect.ensuring(Effect.sync(() => k.fill(0))),
    );
    return { encapsulation, body };
  });

export const unwrap = (recipient: string, secret: Uint8Array, purpose: string, box: Box) =>
  Effect.gen(function* () {
    const shared = yield* Effect.try({
      try: () => kem.decapsulate(base64.decode(box.encapsulation), secret),
      catch: crypto_error,
    });
    const info = wrapping_info(purpose, recipient, box.encapsulation);
    const open = (binding: string) =>
      Effect.acquireUseRelease(
        Effect.sync(() => derive(shared, binding)),
        (key) => decrypt(key, purpose, box.body),
        (key) => Effect.sync(() => key.fill(0)),
      );
    return yield* open(compact_info(info)).pipe(
      Effect.catchTag("Integrity", () => open(info)),
      Effect.ensuring(Effect.sync(() => shared.fill(0))),
    );
  });

export const project_keys = (seed: Uint8Array) => {
  const pair = kem.keygen(derive(seed, "project/kem", 64));
  const credential = base64.encode(derive(seed, "project/credential"));
  return {
    recipient: base64.encode(pair.publicKey),
    secret: Redacted.make(pair.secretKey),
    credential: Redacted.make(credential),
  };
};

export const new_exchange = Effect.sync(() => {
  const keys = kem.keygen();
  return { recipient: base64.encode(keys.publicKey), secret: Redacted.make(keys.secretKey) };
});

export const Lock = Schema.Struct({
  version: Schema.Literal(1),
  owner: fingerprint,
  salt: encoded(22, 22),
  body: encoded(80, 80),
});
export type Lock = typeof Lock.Type;

const access_key = (password: string, salt: string) =>
  Effect.tryPromise({
    try: () => argon2id(utf8(password), base64.decode(salt), { m: 65536, t: 3, p: 4, dkLen: 32 }),
    catch: () => new Unavailable({ message: "This device needs more memory to unlock Passwords." }),
  });

export const check_passphrase = (password: string) =>
  Array.from(password.trim()).length < 15 || Array.from(password).length > 1024
    ? invalid("Choose a passphrase between 15 and 1,024 characters.")
    : Effect.void;

export const lock = (user: Identity, password: string) =>
  Effect.gen(function* () {
    yield* check_passphrase(password);
    const salt = yield* Effect.sync(() => base64.encode(random(16)));
    const local = yield* access_key(password, salt);
    const owner = user.profile.id;
    const body = yield* encrypt(local, "unlock/" + owner, Redacted.value(user.seed)).pipe(
      Effect.ensuring(Effect.sync(() => local.fill(0))),
    );
    return Lock.make({ version: 1, owner, salt, body });
  });

export const unlock = (locked: Lock, password: string) =>
  Effect.gen(function* () {
    const local = yield* access_key(password, locked.salt);
    const seed = yield* decrypt(local, "unlock/" + locked.owner, locked.body).pipe(
      Effect.ensuring(Effect.sync(() => local.fill(0))),
      Effect.mapError(() => new Invalid({ message: "That passphrase didn’t unlock Passwords." })),
    );
    const user = identity(seed);
    if (user.profile.id !== locked.owner) return yield* integrity();
    return user;
  });

export const seal_private = (user: Identity, purpose: string, data: string) =>
  encrypt(derive(Redacted.value(user.seed), "private/" + purpose), purpose, utf8(data));

export const open_private = (user: Identity, purpose: string, box: string) =>
  Effect.map(
    decrypt(derive(Redacted.value(user.seed), "private/" + purpose), purpose, box),
    (bytes) => new TextDecoder().decode(bytes),
  );
