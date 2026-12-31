import { Schema } from "effect";
import { AccountId, Base64url32, ConnectionId, Rfc3339 } from "./v1.ts";

const RedirectUri = Schema.String.pipe(Schema.minLength(1), Schema.maxLength(512));

export const RegisterReq = Schema.Struct({
  client_name: Schema.optional(Schema.String),
  redirect_uris: Schema.Array(RedirectUri).pipe(Schema.minItems(1), Schema.maxItems(10)),
});
export const RegisterResp = Schema.Struct({
  client_id: Schema.String,
  client_id_issued_at: Schema.Int,
  client_name: Schema.String,
  redirect_uris: Schema.Array(Schema.String),
  grant_types: Schema.Array(Schema.String),
  response_types: Schema.Array(Schema.String),
  token_endpoint_auth_method: Schema.Literal("none"),
});

export const AppRequest = Schema.Struct({
  response_type: Schema.Literal("code"),
  client_id: Schema.String.pipe(Schema.minLength(1), Schema.maxLength(64)),
  redirect_uri: RedirectUri,
  code_challenge: Base64url32,
  code_challenge_method: Schema.Literal("S256"),
  resource: Schema.optional(Schema.String.pipe(Schema.maxLength(512))),
  state: Schema.optional(Schema.String.pipe(Schema.maxLength(4096))),
});
export type AppRequest = typeof AppRequest.Type;

export const PreviewResp = Schema.Struct({
  name: Schema.String,
  destination: Schema.String,
  decline_url: Schema.String,
});
export const ApproveResp = Schema.Struct({ redirect_url: Schema.String });

export const TokenResp = Schema.Struct({
  access_token: Schema.String,
  token_type: Schema.Literal("Bearer"),
  expires_in: Schema.Int,
  refresh_token: Schema.String,
  scope: Schema.String,
});

export const ServerMetadata = Schema.Struct({
  issuer: Schema.String,
  authorization_endpoint: Schema.String,
  token_endpoint: Schema.String,
  registration_endpoint: Schema.String,
  response_types_supported: Schema.Array(Schema.String),
  grant_types_supported: Schema.Array(Schema.String),
  code_challenge_methods_supported: Schema.Array(Schema.String),
  token_endpoint_auth_methods_supported: Schema.Array(Schema.String),
  scopes_supported: Schema.Array(Schema.String),
  authorization_response_iss_parameter_supported: Schema.Boolean,
});

export const ResourceMetadata = Schema.Struct({
  resource: Schema.String,
  resource_name: Schema.String,
  authorization_servers: Schema.Array(Schema.String),
  scopes_supported: Schema.Array(Schema.String),
  bearer_methods_supported: Schema.Array(Schema.String),
});

export const Connection = Schema.Struct({
  id: ConnectionId,
  name: Schema.String,
  created_at: Rfc3339,
  last_used_at: Schema.NullOr(Rfc3339),
});
export const ListResp = Schema.Struct({ connections: Schema.Array(Connection) });
export const RevokeResp = Schema.Struct({ revoked: Schema.Boolean });

export const ConfirmReq = Schema.Struct({ connection: ConnectionId });
export const ConfirmResp = Schema.Struct({ account_id: AccountId, id: ConnectionId, name: Schema.String });
