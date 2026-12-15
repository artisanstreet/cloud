import { Schema } from "effect";
import { Public, encoded, fingerprint } from "../crypto.ts";
import { uuid } from "../model.ts";
import { engines, actions, type Engine } from "./protocol.ts";

const engine = Schema.Literals(engines);
const action = Schema.Literals(actions);
const revision = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 2147483647 }));
const recipient = Schema.Struct({
  id: fingerprint,
  box: Schema.Struct({ encapsulation: encoded(2091, 2091), body: encoded(80, 80) }),
});

export const Packet = Schema.Struct({
  version: Schema.Literal(1),
  vault: uuid,
  engine,
  revision,
  action,
  author: Public,
  keys: Schema.Array(recipient).check(Schema.isMaxLength(256)),
  ciphertext: Schema.NullOr(encoded(39, 49152)),
  signature: encoded(6170, 6170),
});
export type Packet = typeof Packet.Type;
const Device = Schema.Struct({
  machine_id: Schema.String,
  label: Schema.String,
  profile: Public,
  enabled: Schema.Boolean,
  revision,
});
export type Device = typeof Device.Type;
export const Vault = Schema.Struct({
  id: uuid,
  owner: Schema.NullOr(Public),
  recovery: Schema.NullOr(Public),
  devices: Schema.Array(Device),
  entries: Schema.Array(Packet).check(Schema.isMaxLength(engines.length)),
  history: Schema.Array(Schema.Struct({
    engine, revision, action, author: fingerprint, created_at: Schema.String,
  })),
});
export type Vault = typeof Vault.Type;
export type Snapshot = Vault & { readonly stamp: string };
export const Result = Schema.Union([
  Schema.Struct({ vault: Vault, stamp: fingerprint }),
  Schema.Struct({ unchanged: Schema.Literal(true) }),
]);
export type Withdrawal = Pick<Access, "vault" | "id" | "signature">;
export type Access = {
  readonly vault: string;
  readonly id: string;
  readonly revision: number;
  readonly enabled: boolean;
  readonly signature: string;
};

export const providers = {
  openai: { engine: "codex", name: "OpenAI API key" },
  anthropic: { engine: "claude", name: "Anthropic API key" },
  "claude-token": { engine: "claude", name: "Claude setup token" },
  opencode: { engine: "opencode", name: "OpenCode Zen API key" },
  gemini: { engine: "antigravity", name: "Gemini API key" },
} as const satisfies Record<string, { engine: Engine; name: string }>;
export type Provider = keyof typeof providers;
const secret = Schema.String.check(Schema.isBetweenLength(1, 16384), Schema.isPattern(/^[!-~]+$/));
export const Credential = Schema.Struct({
  kind: Schema.Literals(["openai", "anthropic", "claude-token", "opencode", "gemini"]),
  secret,
});
export type Credential = typeof Credential.Type;
export const engine_of = (credential: Credential) => providers[credential.kind].engine;
