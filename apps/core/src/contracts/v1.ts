import { JSONSchema, Schema } from "effect";

const ulid26 = "[0-9A-HJKMNP-TV-Z]{26}";
const id_pattern = (prefix: string) => new RegExp(`^${prefix}_${ulid26}$`);

export const AccountId = Schema.String.pipe(Schema.pattern(id_pattern("acct")));
export const SessionId = Schema.String.pipe(Schema.pattern(id_pattern("sess")));
export const MachineId = Schema.String.pipe(Schema.pattern(id_pattern("mch")));
export const EnrollmentId = Schema.String.pipe(Schema.pattern(id_pattern("enr")));
export const LoginRequestId = Schema.String.pipe(Schema.pattern(id_pattern("logreq")));
export const OauthFlowId = Schema.String.pipe(Schema.pattern(id_pattern("oflow")));
export const PasskeyId = Schema.String.pipe(Schema.pattern(id_pattern("pky")));
export const PasskeyRequestId = Schema.String.pipe(Schema.pattern(id_pattern("pkreq")));
export const ConnectionId = Schema.String.pipe(Schema.pattern(id_pattern("conn")));
export const BundleId = Schema.String.pipe(Schema.pattern(id_pattern("bundle")));
export const EventId = Schema.String.pipe(Schema.pattern(id_pattern("evt")));

export type AccountId = typeof AccountId.Type;
export type MachineId = typeof MachineId.Type;

export const LegacyPlanTier = Schema.Literal("free", "go", "pro", "ultra");
export type LegacyPlanTier = typeof LegacyPlanTier.Type;

export const PlanExtension = Schema.Literal("adr");
export type PlanExtension = typeof PlanExtension.Type;

export const Subscription = Schema.Union(
  Schema.Struct({ kind: Schema.Literal("free") }),
  Schema.Struct({ kind: Schema.Literal("plus"), extensions: Schema.NonEmptyArray(PlanExtension) }),
  Schema.Struct({ kind: Schema.Literal("infinite") }),
  Schema.Struct({ kind: Schema.Literal("staff") }),
);
export type Subscription = typeof Subscription.Type;

export const Allowance = Schema.Union(
  Schema.Struct({ kind: Schema.Literal("limited"), bytes: Schema.Number }),
  Schema.Struct({ kind: Schema.Literal("unlimited") }),
);
export type Allowance = typeof Allowance.Type;

export const Capabilities = Schema.Struct({ remote_desktop: Schema.Boolean });
export type Capabilities = typeof Capabilities.Type;

export const Rfc3339 = Schema.String.pipe(
  Schema.filter((s) => !Number.isNaN(Date.parse(s)), {
    message: () => "expected RFC 3339 timestamp",
  }),
);

export const Base64url = Schema.String.pipe(Schema.pattern(/^[A-Za-z0-9_-]+$/));
export const Base64url32 = Schema.String.pipe(Schema.pattern(/^[A-Za-z0-9_-]{43}$/));
export const Sha256Hex = Schema.String.pipe(Schema.pattern(/^[0-9a-f]{64}$/));

export const JwkOkp = Schema.Struct({
  kty: Schema.Literal("OKP"),
  crv: Schema.Literal("Ed25519"),
  x: Base64url32,
});
export type JwkOkp = typeof JwkOkp.Type;

export const ErrorBody = Schema.Struct({
  error: Schema.Struct({
    code: Schema.String,
    message: Schema.String,
    request_id: Schema.String,
  }),
});

export const Email = Schema.String.pipe(Schema.pattern(/^[^@\s]+@[^@\s]+\.[^@\s]+$/));

export const MagicRequest = Schema.Struct({
  email: Email,
  displayName: Schema.optional(Schema.String),
  deviceName: Schema.optional(Schema.String),
});
export const MagicRequestResp = Schema.Struct({
  request_id: LoginRequestId,
  request_secret: Schema.String,
  expires_at: Rfc3339,
});

export const MagicStatusReq = Schema.Struct({
  requestId: LoginRequestId,
  requestSecret: Schema.String,
});
export const MagicStatusResp = Schema.Struct({
  request_id: LoginRequestId,
  status: Schema.Literal("pending", "email_approved", "completed", "expired"),
  totp_required: Schema.Boolean,
  phone: Schema.optional(Schema.Boolean),
  email: Email,
  expires_at: Rfc3339,
});

export const MagicConsumeReq = Schema.Struct({
  token: Schema.String,
  requestSecret: Schema.optional(Schema.String),
});
export const MagicConsumeResp = Schema.Struct({
  request_id: LoginRequestId,
  status: Schema.Literal("pending", "email_approved", "completed", "expired"),
  totp_required: Schema.Boolean,
  phone: Schema.optional(Schema.Boolean),
});

export const MagicConfirmResp = Schema.Struct({
  status: Schema.Literal("confirmation_required"),
});

export const MagicFinalizeReq = Schema.Struct({
  requestId: LoginRequestId,
  requestSecret: Schema.String,
  totpCode: Schema.optional(Schema.String),
  recoveryCode: Schema.optional(Schema.String),
  phoneApproval: Schema.optional(Base64url32),
});
export const MagicFinalizeResp = Schema.Struct({
  session_id: SessionId,
  account_id: AccountId,
  expires_at: Rfc3339,
  totp_verified: Schema.Boolean,
});

export const TotpEnrollResp = Schema.Struct({
  otpauth_url: Schema.String,
  recovery_codes: Schema.Array(Schema.String),
});
export const TotpVerifyReq = Schema.Struct({ code: Schema.String });
export const TotpVerifyResp = Schema.Struct({ enrolled: Schema.Boolean });
export const TotpDisableReq = Schema.Struct({ code: Schema.String });
export const TotpDisableResp = Schema.Struct({ disabled: Schema.Boolean });

export const SessionInfo = Schema.Struct({
  id: SessionId,
  is_current: Schema.Boolean,
  device_name: Schema.String,
  browser: Schema.NullOr(Schema.String),
  device: Schema.NullOr(Schema.String),
  country_code: Schema.NullOr(Schema.String),
  last_seen_at: Schema.NullOr(Rfc3339),
  totp_verified_at: Schema.NullOr(Rfc3339),
  created_at: Rfc3339,
  expires_at: Rfc3339,
  revoked_at: Schema.NullOr(Rfc3339),
});
export const SessionListResp = Schema.Struct({ sessions: Schema.Array(SessionInfo) });

export const MeMachine = Schema.Struct({
  id: MachineId,
  public_key: JwkOkp,
  label: Schema.String,
  created_at: Rfc3339,
  revoked_at: Schema.NullOr(Rfc3339),
});
export const SignedInAccount = Schema.Struct({
  account_id: AccountId,
  email: Email,
  display_name: Schema.String,
  avatar_url: Schema.NullOr(Schema.String),
  plan: LegacyPlanTier,
  subscription: Subscription,
});
export const SignedInAccountsResp = Schema.Struct({ accounts: Schema.Array(SignedInAccount) });

export const ProfileResp = Schema.Struct({
  display_name: Schema.String,
  username: Schema.NullOr(Schema.String),
  avatar_url: Schema.NullOr(Schema.String),
  phone: Schema.NullOr(Schema.String),
});
export const ProfilePhoneReq = Schema.Struct({
  phone: Schema.NullOr(Schema.String.pipe(Schema.pattern(/^\+[1-9][0-9]{7,14}$/))),
});
export const ProfileNameReq = Schema.Struct({
  displayName: Schema.String.pipe(Schema.minLength(1), Schema.maxLength(120)),
});
export const ProfileUsernameReq = Schema.Struct({
  username: Schema.String.pipe(Schema.pattern(/^[a-z0-9][a-z0-9_-]{0,31}$/)),
});
export const ProfileAvatarReq = Schema.Struct({
  avatar: Schema.String.pipe(Schema.maxLength(350000)),
});

export const MeResp = Schema.Struct({
  account_id: AccountId,
  email: Email,
  display_name: Schema.String,
  avatar_url: Schema.NullOr(Schema.String),
  plan: LegacyPlanTier,
  subscription: Subscription,
  totp_enrolled: Schema.Boolean,
  machines: Schema.Array(MeMachine),
  latest_config_version: Schema.NullOr(Schema.Number),
});

export const EnrollmentStartReq = Schema.Struct({
  publicKey: JwkOkp,
  label: Schema.String,
  timestamp: Schema.Number,
  proof: Base64url,
});
export const EnrollmentStartResp = Schema.Struct({
  enrollment_id: EnrollmentId,
  code: Schema.String,
  expires_at: Rfc3339,
  key_fingerprint: Base64url,
});

export const EnrollmentClaimReq = Schema.Struct({ code: Schema.String });
export const EnrollmentClaimResp = Schema.Struct({
  enrollment_id: EnrollmentId,
  status: Schema.Literal("claimed"),
});

export const EnrollmentStatusResp = Schema.Struct({
  enrollment_id: EnrollmentId,
  status: Schema.Literal("pending", "claimed", "confirmed", "expired", "voided"),
  account_id: Schema.NullOr(AccountId),
  email: Schema.NullOr(Email),
  display_name: Schema.NullOr(Schema.String),
  expires_at: Rfc3339,
});

export const EnrollmentConfirmReq = Schema.Struct({
  enrollmentId: EnrollmentId,
  accountId: AccountId,
  confirmation: Base64url,
});
export const EnrollmentConfirmResp = Schema.Struct({
  machine_id: MachineId,
  account_id: AccountId,
});

const ipv4_literal = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const ipv6_literal = /^[0-9a-f:]{2,39}$/i;

export const is_ip_literal = (text: string) =>
  ipv4_literal.test(text) || (ipv6_literal.test(text) && text.includes(":") && (text.match(/::/g) ?? []).length <= 1);

export const MachineEndpoint = Schema.Struct({
  kind: Schema.Literal("lan", "overlay", "public"),
  address: Schema.String.pipe(Schema.filter(is_ip_literal, { message: () => "an IPv4 or IPv6 address literal" })),
  port: Schema.Int.pipe(Schema.between(1, 65535)),
});
export type MachineEndpoint = typeof MachineEndpoint.Type;
export const MAX_MACHINE_ENDPOINTS = 16;
export const MachineEndpointsReq = Schema.Struct({
  endpoints: Schema.Array(MachineEndpoint).pipe(Schema.maxItems(MAX_MACHINE_ENDPOINTS)),
});
export const MachineEndpointsResp = Schema.Struct({ endpoints_at: Rfc3339 });

export const MachineRenameReq = Schema.Struct({
  label: Schema.String.pipe(Schema.minLength(1), Schema.maxLength(120)),
});
export const MachineRenameResp = Schema.Struct({ label: Schema.String });

export const MachineInfo = Schema.Struct({
  id: MachineId,
  public_key: JwkOkp,
  label: Schema.String,
  created_at: Rfc3339,
  revoked_at: Schema.NullOr(Rfc3339),
  last_seen_at: Schema.NullOr(Rfc3339),
  endpoints: Schema.Array(MachineEndpoint),
  endpoints_at: Schema.NullOr(Rfc3339),
  ml_dsa_key: Schema.NullOr(Schema.String),
});
export const MlDsa65Key = Schema.String.pipe(Schema.pattern(/^[A-Za-z0-9_-]{2603}$/));
export const MlDsa65Signature = Schema.String.pipe(Schema.pattern(/^[A-Za-z0-9_-]{4412}$/));
export const MachineMlDsaKeyReq = Schema.Struct({ mlDsaKey: MlDsa65Key, proof: MlDsa65Signature });
export const MachineMlDsaKeyResp = Schema.Struct({ registered: Schema.Literal(true) });

export const MachineListResp = Schema.Struct({ machines: Schema.Array(MachineInfo) });

export const RelayQuotaResp = Schema.Struct({
  plan: LegacyPlanTier,
  subscription: Subscription,
  allowance: Allowance,
  period: Schema.String.pipe(Schema.pattern(/^\d{4}-\d{2}$/)),
  bytes_used: Schema.Number,
  bytes_limit: Schema.Number,
  bytes_remaining: Schema.Number,
  resets_at: Rfc3339,
});

export const RelayTicketReq = Schema.Struct({
  machineId: Schema.optional(MachineId),
  cnfPubX: Schema.optional(Base64url32),
  cnfMlDsaHash: Schema.optional(Sha256Hex),
});
export const RelayTicketResp = Schema.Struct({
  ticket: Schema.String,
  expires_at: Rfc3339,
  relay_url: Schema.String,
  quota: RelayQuotaResp,
});

export const RelayPeerReq = Schema.Struct({
  cnfPubX: Base64url32,
  cnfMlDsaHash: Schema.optional(Sha256Hex),
  directTicketHash: Schema.optional(Sha256Hex),
});
export const RelayPeerResp = Schema.Struct({
  account_id: AccountId,
  plus: Schema.Boolean,
  capabilities: Capabilities,
});

export const RelayAdmitReq = Schema.Struct({
  ticket: Schema.String.pipe(Schema.minLength(10), Schema.maxLength(256)),
  accountId: AccountId,
  machineId: MachineId,
});
export const RelayAdmitResp = Schema.Struct({
  account_id: AccountId,
  machine_id: MachineId,
  role: Schema.Literal("client", "forge"),
  cnf_pub_x: Base64url32,
  quota_remaining_bytes: Schema.Number,
  allowance: Allowance,
});

export const PlanAssignReq = Schema.Struct({
  account: Schema.Union(AccountId, Email),
  subscription: Subscription,
});
export const PlanAssignResp = Schema.Struct({
  account_id: AccountId,
  email: Email,
  subscription: Subscription,
  allowance: Allowance,
  capabilities: Capabilities,
});

export const RelayUsageReq = Schema.Struct({
  accountId: AccountId,
  deltaBytes: Schema.Number,
});

export const McpServer = Schema.Struct({
  name: Schema.String.pipe(Schema.minLength(1), Schema.maxLength(120)),
  command: Schema.optional(Schema.String.pipe(Schema.maxLength(500))),
  args: Schema.optional(Schema.Array(Schema.String.pipe(Schema.maxLength(500)))),
  url: Schema.optional(Schema.String.pipe(Schema.maxLength(2000))),
});
export const SkillFile = Schema.Struct({
  path: Schema.String.pipe(Schema.minLength(1), Schema.maxLength(256)),
  contentBase64: Base64url,
  sha256: Sha256Hex,
});
export type SkillFile = typeof SkillFile.Type;
export const SkillFileResp = Schema.Struct({
  path: Schema.String.pipe(Schema.minLength(1), Schema.maxLength(256)),
  content_base64: Base64url,
  sha256: Sha256Hex,
});
export type SkillFileResp = typeof SkillFileResp.Type;
export const SkillRef = Schema.Struct({
  name: Schema.String.pipe(Schema.minLength(1), Schema.maxLength(120)),
  source: Schema.String.pipe(Schema.minLength(1), Schema.maxLength(2000)),
  version: Schema.optional(Schema.String.pipe(Schema.maxLength(60))),
  bundle: Schema.optional(
    Schema.Struct({
      files: Schema.Array(SkillFile).pipe(Schema.minItems(1), Schema.maxItems(64)),
    }),
  ),
});
export const SkillRefResp = Schema.Struct({
  name: Schema.String.pipe(Schema.minLength(1), Schema.maxLength(120)),
  source: Schema.String.pipe(Schema.minLength(1), Schema.maxLength(2000)),
  version: Schema.optional(Schema.String.pipe(Schema.maxLength(60))),
  bundle: Schema.optional(
    Schema.Struct({
      files: Schema.Array(SkillFileResp).pipe(Schema.minItems(1), Schema.maxItems(64)),
    }),
  ),
});
export const FleetPreferences = Schema.Struct({
  skill_states: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  mcp_endpoints: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  claude_enabled: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  codex_enabled: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  opencode_enabled: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  antigravity_enabled: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  claude_code_mode: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  codex_code_mode: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  codex_background_compaction: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  opencode_code_mode: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  hide_bad_model_options: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  model_customizations: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  suggestions: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  you_should_know: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  summary_titles: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  continue_after_restart: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  retry_when_overloaded: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  continue_after_usage_limit: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  curated_models: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  show_all_models: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  notifications: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  cache_warnings: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  remote_desktops: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  lower_refresh_rate: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  theme: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  onboarding_complete: Schema.optional(Schema.Literal("true")),
  voice_enabled: Schema.optional(Schema.Literal("true", "false")),
  speech_model: Schema.optional(Schema.String.pipe(Schema.maxLength(128))),
  telemetry: Schema.optional(Schema.Literal("true", "false")),
  share_usage: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  share_crashes: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  speech_language: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  artisan_system_prompt: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  dark_mode: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  browser: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  font_set: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  streaming_mode: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  displayed_artwork: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  graphics_vsync: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  reduced_motion: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  high_contrast: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  default_engine_config: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  global_prompt: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  model_engine_configs: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  harness_engine_configs: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
  model_groups: Schema.optional(Schema.String.pipe(Schema.maxLength(131072))),
});
export const FleetUpdate = Schema.Struct({
  initialize: Schema.Boolean,
  preferences: FleetPreferences,
});
export const FleetState = Schema.Struct({
  revision: Schema.Number,
  preferences: FleetPreferences,
});

export const EditorManifest = Schema.Struct({
  format: Schema.Literal("ast-editor-config/1"),
  mcpServers: Schema.Array(McpServer),
  skills: Schema.Array(SkillRef),
  globalPrompt: Schema.optional(Schema.String),
});
export type EditorManifest = typeof EditorManifest.Type;

export const EditorManifestResp = Schema.Struct({
  format: Schema.Literal("ast-editor-config/1"),
  mcp_servers: Schema.Array(McpServer),
  skills: Schema.Array(SkillRefResp),
  global_prompt: Schema.optional(Schema.String),
});
export type EditorManifestResp = typeof EditorManifestResp.Type;

export const BundlePublishReq = Schema.Struct({ manifest: EditorManifest });
export const BundleInfo = Schema.Struct({
  id: BundleId,
  version: Schema.Number,
  content_hash: Sha256Hex,
  r2_key: Schema.String,
  created_at: Rfc3339,
});
export const BundleLatestResp = Schema.Struct({
  bundle: Schema.NullOr(BundleInfo),
  manifest: Schema.NullOr(EditorManifestResp),
});

export const ConfigStateReq = Schema.Struct({
  bundleId: BundleId,
  status: Schema.Literal("applied", "failed"),
  detail: Schema.optional(Schema.String),
});
export const ConfigStateResp = Schema.Struct({
  machine_id: MachineId,
  bundle_id: BundleId,
  status: Schema.Literal("applied", "failed"),
  applied_at: Rfc3339,
});

export const ActivityEvent = Schema.Struct({
  id: EventId,
  machine_id: Schema.NullOr(MachineId),
  kind: Schema.String,
  detail: Schema.Unknown,
  ip: Schema.NullOr(Schema.String),
  created_at: Rfc3339,
});
export const ActivityResp = Schema.Struct({ events: Schema.Array(ActivityEvent) });

export const DeletionRequestReq = Schema.Struct({
  totpCode: Schema.optional(Schema.String),
});
export const DeletionStatusResp = Schema.Struct({
  status: Schema.Literal("none", "pending", "cancelled", "done"),
  requested_at: Schema.NullOr(Rfc3339),
  purge_after: Schema.NullOr(Rfc3339),
  completed_at: Schema.NullOr(Rfc3339),
});

export const SignInKind = Schema.Literal("email", "google", "github");
export const OauthProvider = Schema.Literal("google", "github");

export const OauthStartReq = Schema.Struct({ provider: OauthProvider });
export const OauthStartResp = Schema.Struct({
  flow_id: OauthFlowId,
  flow_secret: Base64url,
  authorize_url: Schema.String,
  expires_at: Rfc3339,
});

export const OauthCallbackReq = Schema.Struct({
  flowId: OauthFlowId,
  flowSecret: Base64url,
  state: Base64url,
  code: Schema.String.pipe(Schema.minLength(1), Schema.maxLength(2048)),
});
export const OauthCallbackResp = Schema.Union(
  Schema.Struct({
    outcome: Schema.Literal("signed_in"),
    session_id: SessionId,
    account_id: AccountId,
    expires_at: Rfc3339,
    totp_verified: Schema.Boolean,
  }),
  Schema.Struct({ outcome: Schema.Literal("second_factor_required"), phone: Schema.optional(Schema.Boolean) }),
  Schema.Struct({
    outcome: Schema.Literal("signup_required"),
    email: Email,
    display_name: Schema.String,
    avatar_url: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({ outcome: Schema.Literal("linked"), provider: OauthProvider }),
  Schema.Struct({ outcome: Schema.Literal("linked_elsewhere") }),
  Schema.Struct({ outcome: Schema.Literal("email_taken"), email: Email }),
  Schema.Struct({ outcome: Schema.Literal("no_verified_email") }),
);

export const OauthSecondFactorReq = Schema.Struct({
  flowId: OauthFlowId,
  flowSecret: Base64url,
  totpCode: Schema.optional(Schema.String),
  recoveryCode: Schema.optional(Schema.String),
  phoneApproval: Schema.optional(Base64url32),
});

export const OauthSignupReq = Schema.Struct({
  flowId: OauthFlowId,
  flowSecret: Base64url,
  displayName: Schema.String.pipe(Schema.maxLength(120)),
});

export const DesktopGrantReq = Schema.Struct({ challenge: Base64url32 });
export const DesktopGrantResp = Schema.Struct({ code: Base64url32, expires_at: Rfc3339 });

export const DesktopRedeemReq = Schema.Struct({
  code: Schema.String.pipe(Schema.maxLength(256)),
  verifier: Base64url32,
});

export const RemoteApproveReq = Schema.Struct({ challenge: Base64url32 });
export const RemoteApproveResp = Schema.Struct({ expires_at: Rfc3339 });

export const RemoteRedeemReq = Schema.Struct({ verifier: Base64url32 });
export const RemoteRedeemResp = Schema.Union(
  Schema.Struct({ outcome: Schema.Literal("pending") }),
  Schema.Struct({
    outcome: Schema.Literal("signed_in"),
    session_id: SessionId,
    account_id: AccountId,
    expires_at: Rfc3339,
    totp_verified: Schema.Boolean,
  }),
);

const bounded_base64url = (max: number) => Base64url.pipe(Schema.maxLength(max));
const CredentialId = bounded_base64url(1364);
const ClientDataJson = bounded_base64url(8192);

export const PasskeyOptionsResp = Schema.Struct({
  request_id: PasskeyRequestId,
  challenge: Base64url32,
  rp_id: Schema.String,
  expires_at: Rfc3339,
});
export const PasskeyAssertion = Schema.Struct({
  id: CredentialId,
  client_data_json: ClientDataJson,
  authenticator_data: bounded_base64url(8192),
  signature: bounded_base64url(2048),
  user_handle: bounded_base64url(86),
});
export type PasskeyAssertion = typeof PasskeyAssertion.Type;
export const PasskeyFinishReq = Schema.Struct({
  request_id: PasskeyRequestId,
  credential: PasskeyAssertion,
});

export const PasskeyStepUpReq = Schema.Struct({ totp_code: Schema.optional(Schema.String) });
export const PasskeyRegisterOptionsResp = Schema.Struct({
  request_id: PasskeyRequestId,
  challenge: Base64url32,
  rp_id: Schema.String,
  rp_name: Schema.String,
  user: Schema.Struct({ id: Base64url32, name: Schema.String, display_name: Schema.String }),
  exclude: Schema.Array(Base64url),
  expires_at: Rfc3339,
});
export const PasskeyAttestation = Schema.Struct({
  id: CredentialId,
  client_data_json: ClientDataJson,
  attestation_object: bounded_base64url(65536),
});
export type PasskeyAttestation = typeof PasskeyAttestation.Type;
export const SignupStartReq = Schema.Struct({ email: Email.pipe(Schema.maxLength(254)) });
export const SignupStartResp = Schema.Struct({ request_id: Base64url32, expires_at: Rfc3339 });
export const SignupUsernameReq = Schema.Struct({
  request_id: Base64url32,
  username: ProfileUsernameReq.fields.username,
});
export const SignupUsernameResp = Schema.Struct({ available: Schema.Boolean });
export const SignupOptionsReq = Schema.Struct({
  request_id: Base64url32,
  display_name: ProfileNameReq.fields.displayName,
  code: Schema.String.pipe(Schema.pattern(/^\d{6}$/)),
});
export const SignupFinishReq = Schema.Struct({
  request_id: PasskeyRequestId,
  username: ProfileUsernameReq.fields.username,
  credential: PasskeyAttestation,
});
export const PasskeyRegisterReq = Schema.Struct({
  request_id: PasskeyRequestId,
  name: Schema.String.pipe(
    Schema.maxLength(120),
    Schema.filter((name) => name.trim() !== "", { message: () => "a name" }),
  ),
  credential: PasskeyAttestation,
});
export const Passkey = Schema.Struct({
  id: PasskeyId,
  name: Schema.String,
  created_at: Rfc3339,
  last_used_at: Schema.NullOr(Rfc3339),
});
export const PasskeyRegisterResp = Schema.Struct({ passkey: Passkey });
export const PasskeyListResp = Schema.Struct({ passkeys: Schema.Array(Passkey) });

export const SignInMethod = Schema.Struct({ kind: SignInKind, created_at: Rfc3339 });
export const SignInMethodsResp = Schema.Struct({ email: Email, legacy_email: Schema.Boolean, methods: Schema.Array(SignInMethod) });
export const SignInMethodRemoveReq = Schema.Struct({ totpCode: Schema.optional(Schema.String) });

export const McpClientDocument = Schema.Struct({
  client_id: Schema.String,
  client_name: Schema.String,
  client_uri: Schema.String,
  redirect_uris: Schema.Array(Schema.String),
  grant_types: Schema.Array(Schema.String),
  response_types: Schema.Array(Schema.String),
  token_endpoint_auth_method: Schema.Literal("none"),
});

export const VersionResp = Schema.Struct({
  api: Schema.String,
  contracts: Schema.String,
  openapi: Schema.String,
});

export function decode_request<A, I>(schema: Schema.Schema<A, I>, input: unknown): A {
  return Schema.decodeUnknownSync(schema, { onExcessProperty: "error" })(input);
}

export function encode_response<A, I>(schema: Schema.Schema<A, I>, value: A): I {
  return Schema.encodeUnknownSync(schema)(value) as I;
}

export function json_schema_for<A, I>(schema: Schema.Schema<A, I>): Record<string, unknown> {
  return JSONSchema.make(schema) as unknown as Record<string, unknown>;
}
