import { sha256 } from "@noble/hashes/sha2.js";
import { utf8ToBytes as utf8 } from "@noble/hashes/utils.js";
import { ml_dsa87 as dsa } from "@noble/post-quantum/ml-dsa.js";
import { base64urlnopad as base64 } from "@scure/base";
import type { Public } from "./crypto.ts";
import type { Packet } from "./envelope.ts";
import type { Access } from "./model.ts";

export const suite = "artisan-passwords-v1";
export const digest = (value: string) => base64.encode(sha256(utf8(value)));
export const identity_id = ({ kem, signer }: Omit<Public, "id">) =>
  digest([suite, kem, signer].join(":"));
export type PhoneChallenge = {
  readonly id: string;
  readonly device_id: string;
  readonly action: "enable" | "disable" | "email" | "google" | "github";
  readonly email: string;
  readonly country: string | null;
  readonly requester: string;
  readonly expires_at: string;
  readonly factor_id: string | null;
  readonly recovery_hash: string | null;
};
export const phone_message = (challenge: PhoneChallenge) =>
  JSON.stringify([
    suite,
    "phone",
    challenge.id,
    challenge.device_id,
    challenge.action,
    challenge.email,
    challenge.country,
    challenge.requester,
    challenge.expires_at,
    challenge.factor_id,
    challenge.recovery_hash,
  ]);
export const phone_recovery_hash = (code: string) =>
  digest(JSON.stringify([suite, "phone-recovery", code.trim()]));

export const context = (purpose: string) => utf8(suite + "/" + purpose);
export const describe_access = (access: Access) =>
  JSON.stringify([
    access.vault,
    access.epoch,
    access.policy.credentials,
    access.policy.factors,
    access.approvals.map(({ id, scope, expires }) => [id, scope, expires]),
    access.members.map(({ profile, role }) => [profile.id, role]),
  ]);

export const deletion_message = (
  owner: string,
  target: { readonly id: string; readonly stamp: string; readonly revision: number },
) => JSON.stringify([owner, target.id, target.revision, target.stamp]);

export const transcript = (packet: Omit<Packet, "signature">) =>
  JSON.stringify([
    packet.version,
    describe_access(packet.access),
    packet.certificate,
    packet.revision,
    packet.author,
    packet.keys.map((box) => [box.encapsulation, box.body]),
    digest(packet.ciphertext),
    packet.releases.map(({ id, expires, box }) => [
      id,
      expires,
      box.encapsulation,
      digest(box.body),
    ]),
  ]);

export const valid_signature = (
  profile: Public,
  purpose: string,
  text: string,
  signature: string,
) =>
  identity_id(profile) === profile.id &&
  dsa.verify(base64.decode(signature), utf8(text), base64.decode(profile.signer), {
    context: context(purpose),
  });

export const enrollment = (account: string, device: string, label: string, hash: string) =>
  JSON.stringify([account, device, label, hash]);

export const link_id = (proof: {
  device: string;
  label: string;
  profile_id: string;
  credential_hash: string;
  verifier: string;
}) =>
  digest(
    JSON.stringify([
      suite,
      "link",
      proof.device,
      proof.label,
      proof.profile_id,
      proof.credential_hash,
      proof.verifier,
    ]),
  );

export const request_id = (recipient: string, hash: string, intent: string) =>
  digest(JSON.stringify([suite, "exchange", recipient, hash, intent]));
