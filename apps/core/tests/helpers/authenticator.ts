import { base64urlnopad as base64url } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes as concat_bytes, randomBytes as random_bytes, utf8ToBytes as utf8_to_bytes } from "@noble/hashes/utils.js";
import { isoCBOR as iso_cbor } from "@simplewebauthn/server/helpers";

export interface CeremonyOverrides {
  readonly origin?: string;
  readonly rp_id?: string;
  readonly user_verified?: boolean;
  readonly user_present?: boolean;
  readonly type?: string;
  readonly challenge?: string;
  readonly sign_count?: number;
  readonly format?: string;
  readonly user_handle?: string;
}

interface Ceremony {
  readonly challenge: string;
  readonly rp_id: string;
}

interface Creation extends Ceremony {
  readonly user: { readonly id: string };
}

const client_data = (type: string, ceremony: Ceremony, overrides: CeremonyOverrides) =>
  utf8_to_bytes(
    JSON.stringify({
      type: overrides.type ?? type,
      challenge: overrides.challenge ?? ceremony.challenge,
      origin: overrides.origin ?? `https://${ceremony.rp_id}`,
      crossOrigin: false,
    }),
  );

const authenticator_data = (ceremony: Ceremony, overrides: CeremonyOverrides, attested: Uint8Array) => {
  const counter = new Uint8Array(4);
  new DataView(counter.buffer).setUint32(0, overrides.sign_count ?? 0);
  const flags =
    (overrides.user_present === false ? 0 : 0x01) |
    (overrides.user_verified === false ? 0 : 0x04) |
    (attested.length > 0 ? 0x40 : 0);
  return concat_bytes(sha256(utf8_to_bytes(overrides.rp_id ?? ceremony.rp_id)), Uint8Array.of(flags), counter, attested);
};

const der_integer = (raw: Uint8Array) => {
  const first = raw.findIndex((byte) => byte !== 0);
  const digits = raw.subarray(first);
  const padded = digits[0]! >= 0x80 ? concat_bytes(Uint8Array.of(0), digits) : digits;
  return concat_bytes(Uint8Array.of(0x02, padded.length), padded);
};

const der_signature = (raw: Uint8Array) => {
  const body = concat_bytes(der_integer(raw.subarray(0, 32)), der_integer(raw.subarray(32)));
  return concat_bytes(Uint8Array.of(0x30, body.length), body);
};

interface KeyMaterial {
  readonly cose: Map<number, number | Uint8Array>;
  readonly sign: (data: Uint8Array<ArrayBuffer>) => Promise<Uint8Array>;
}

const es256_key = async (): Promise<KeyMaterial> => {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const point = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return {
    cose: new Map<number, number | Uint8Array>([[1, 2], [3, -7], [-1, 1], [-2, point.slice(1, 33)], [-3, point.slice(33)]]),
    sign: async (data) =>
      der_signature(new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, data))),
  };
};

const ed25519_key = async (): Promise<KeyMaterial> => {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const point = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return {
    cose: new Map<number, number | Uint8Array>([[1, 1], [3, -8], [-1, 6], [-2, point]]),
    sign: async (data) => new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, pair.privateKey, data)),
  };
};

export async function new_authenticator(algorithm: "ES256" | "EdDSA" = "ES256") {
  const key = await (algorithm === "ES256" ? es256_key() : ed25519_key());
  const credential_id = random_bytes(32);
  const id = base64url.encode(credential_id);
  let user_handle = "";
  return {
    id,
    create(options: Creation, overrides: CeremonyOverrides = {}) {
      user_handle = options.user.id;
      const attested = concat_bytes(
        new Uint8Array(16),
        Uint8Array.of(0, credential_id.length),
        credential_id,
        iso_cbor.encode(key.cose),
      );
      const attestation = new Map<string, string | Uint8Array | Map<string, Uint8Array>>([
        ["fmt", overrides.format ?? "none"],
        ["attStmt", overrides.format ? new Map([["sig", random_bytes(64)]]) : new Map()],
        ["authData", authenticator_data(options, overrides, attested)],
      ]);
      return {
        id,
        client_data_json: base64url.encode(client_data("webauthn.create", options, overrides)),
        attestation_object: base64url.encode(iso_cbor.encode(attestation)),
      };
    },
    async get(options: Ceremony, overrides: CeremonyOverrides = {}) {
      const client_data_json = client_data("webauthn.get", options, overrides);
      const signed_data = authenticator_data(options, overrides, new Uint8Array());
      const signature = await key.sign(new Uint8Array(concat_bytes(signed_data, sha256(client_data_json))));
      return {
        id,
        client_data_json: base64url.encode(client_data_json),
        authenticator_data: base64url.encode(signed_data),
        signature: base64url.encode(signature),
        user_handle: overrides.user_handle ?? user_handle,
      };
    },
  };
}

export type Authenticator = Awaited<ReturnType<typeof new_authenticator>>;
