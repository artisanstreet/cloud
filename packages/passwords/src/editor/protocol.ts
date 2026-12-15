import type { Box, Public } from "../crypto.ts";
import { digest } from "../protocol.ts";

export const engines = ["codex", "claude", "opencode", "antigravity"] as const;
export type Engine = (typeof engines)[number];
export const actions = ["save", "grant", "remove"] as const;
type Header = {
  readonly vault: string;
  readonly engine: Engine;
  readonly revision: number;
};
type Revision = Header & {
  readonly version: 1;
  readonly action: (typeof actions)[number];
  readonly author: Public;
  readonly keys: ReadonlyArray<{ readonly id: string; readonly box: Box }>;
  readonly ciphertext: string | null;
};
type Access = {
  readonly vault: string;
  readonly id: string;
  readonly revision: number;
  readonly enabled: boolean;
};

export const registration = (account: string, machine: string, id: string) =>
  JSON.stringify([account, machine, id]);

export const recovery = (vault: string, previous: string | null, id: string) =>
  JSON.stringify([vault, previous, id]);

export const withdrawal = (vault: string, id: string) => JSON.stringify([vault, id]);

export const permission = ({ vault, id, revision, enabled }: Access) =>
  JSON.stringify([vault, id, revision, enabled]);

export const binding = ({ vault, engine, revision }: Header) =>
  "editor/" + vault + "/" + engine + "/" + revision;

export const message = (packet: Revision) =>
  JSON.stringify([
    packet.version,
    packet.vault,
    packet.engine,
    packet.revision,
    packet.action,
    packet.author.id,
    packet.keys.map(({ id, box }) => [id, box.encapsulation, box.body]),
    packet.ciphertext === null ? null : digest(packet.ciphertext),
  ]);

export const recipients = (vault: {
  readonly owner: Public | null;
  readonly recovery: Public | null;
  readonly devices: ReadonlyArray<{ readonly enabled: boolean; readonly profile: Public }>;
}) => [
  ...(vault.owner ? [vault.owner] : []),
  ...(vault.recovery ? [vault.recovery] : []),
  ...vault.devices.filter((device) => device.enabled).map((device) => device.profile),
].sort((a, b) => (a.id < b.id ? -1 : Number(a.id > b.id)));

export const addressed = (packet: Revision, profiles: ReadonlyArray<Public>) =>
  packet.keys.length === profiles.length &&
  packet.keys.every(({ id }, index) => id === profiles[index]?.id);
