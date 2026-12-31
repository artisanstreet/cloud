import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { describe, expect, it } from "vitest";
import {
  api,
  b64url,
  bearer,
  enroll_machine,
  machine_headers,
  new_machine_keys,
  relay_internal,
  setup_rig,
  sha256_hex_str,
  signup,
  type MachineKeys,
  type TestRig,
} from "../helpers/http.ts";

const KEY_PATH = "/v1/machines/self/ml-dsa-key";
const PEER_PATH = "/v1/relay/peer";
const encoder = new TextEncoder();

type Forge = { readonly machine_id: string; readonly keys: MachineKeys };

const ml_dsa_keys = (seed: number) => {
  const pair = ml_dsa65.keygen(new Uint8Array(32).fill(seed));
  return {
    key: b64url(pair.publicKey),
    sign: (message: string) => b64url(ml_dsa65.sign(encoder.encode(message), pair.secretKey)),
  };
};
type MlDsaKeys = ReturnType<typeof ml_dsa_keys>;

const post = async (rig: TestRig, forge: Forge, path: string, request: unknown, signer?: MlDsaKeys) => {
  const raw_body = JSON.stringify(request);
  const headers = await machine_headers(forge.machine_id, forge.keys, "POST", path, raw_body);
  const canonical = [
    headers["x-ast-timestamp"],
    headers["x-ast-nonce"],
    "POST",
    path,
    sha256_hex_str(raw_body),
  ].join("\n");
  return api(rig.app, "POST", path, {
    headers: signer
      ? { ...headers, "x-ast-ml-dsa-signature": signer.sign(`machine-request\n${canonical}`) }
      : headers,
    raw_body,
  });
};

const registration = (forge: Forge, pair: MlDsaKeys, signer = pair) => ({
  mlDsaKey: pair.key,
  proof: signer.sign(`machine-ml-dsa-key\n${forge.machine_id}\n${forge.keys.public_x}\n${pair.key}`),
});

const enrolled = async () => {
  const rig = await setup_rig();
  const account = await signup(rig, "quantum@example.invalid");
  const forge = await enroll_machine(rig, account, "desktop");
  return { rig, account, forge };
};

describe("machine ML-DSA-65 keys", () => {
  it("lists the key once its holder registers it", async () => {
    const { rig, account, forge } = await enrolled();
    const pair = ml_dsa_keys(1);
    const listed = async () => {
      const { json } = await api(rig.app, "GET", "/v1/machines", { headers: bearer(account.token) });
      return (json as { machines: ReadonlyArray<{ ml_dsa_key: string | null }> }).machines[0]?.ml_dsa_key;
    };
    expect(await listed()).toBeNull();
    expect((await post(rig, forge, KEY_PATH, registration(forge, pair))).status).toBe(200);
    expect(await listed()).toBe(pair.key);
  });

  it("refuses a key its sender cannot sign with", async () => {
    const { rig, forge } = await enrolled();
    const response = await post(rig, forge, KEY_PATH, registration(forge, ml_dsa_keys(1), ml_dsa_keys(2)));
    expect(response.status).toBe(401);
  });

  it("stops accepting the Ed25519 key alone after registration", async () => {
    const { rig, forge } = await enrolled();
    const pair = ml_dsa_keys(1);
    await post(rig, forge, KEY_PATH, registration(forge, pair));
    expect((await post(rig, forge, "/v1/relay/ticket", {})).status).toBe(401);
    expect((await post(rig, forge, "/v1/relay/ticket", {}, ml_dsa_keys(2))).status).toBe(401);
    expect((await post(rig, forge, "/v1/relay/ticket", {}, pair)).status).toBe(200);
  });

  it("never replaces a registered key but accepts it again", async () => {
    const { rig, forge } = await enrolled();
    const pair = ml_dsa_keys(1);
    await post(rig, forge, KEY_PATH, registration(forge, pair));
    expect((await post(rig, forge, KEY_PATH, registration(forge, pair), pair)).status).toBe(200);
    expect((await post(rig, forge, KEY_PATH, registration(forge, ml_dsa_keys(2)), pair)).status).toBe(409);
  });
});

describe("relay clients with an ML-DSA-65 key", () => {
  it("vouches for a client only together with the key its ticket was issued for", async () => {
    const { rig, account, forge } = await enrolled();
    const client = await new_machine_keys();
    const cnfMlDsaHash = sha256_hex_str("client key");
    const issued = await api(rig.app, "POST", "/v1/relay/ticket", {
      headers: bearer(account.token),
      body: { machineId: forge.machine_id, cnfPubX: client.public_x, cnfMlDsaHash },
    });
    const { ticket } = issued.json as { ticket: string };
    await api(rig.app, "POST", "/internal/relay/admit", {
      headers: relay_internal,
      body: { ticket, accountId: account.account_id, machineId: forge.machine_id },
    });
    const ask = (hash?: string) =>
      post(rig, forge, PEER_PATH, { cnfPubX: client.public_x, cnfMlDsaHash: hash });
    expect((await ask()).status).toBe(403);
    expect((await ask(sha256_hex_str("another key"))).status).toBe(403);
    expect((await ask(cnfMlDsaHash)).status).toBe(200);
  });
});
