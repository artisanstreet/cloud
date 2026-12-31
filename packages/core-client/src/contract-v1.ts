import { Schema } from "effect";

const ulid = "[0-9A-HJKMNP-TV-Z]{26}";

const prefixed_id = (prefix: string) =>
  Schema.String.check(Schema.isPattern(new RegExp(`^${prefix}_${ulid}$`)));

const bounded = (min: number, max: number) => Schema.String.check(Schema.isMinLength(min), Schema.isMaxLength(max));

const at_most = (max: number) => Schema.String.check(Schema.isMaxLength(max));

export const AccountId = prefixed_id("acct");
export const SessionId = prefixed_id("sess");
export const MachineId = prefixed_id("mch");
export const EnrollmentId = prefixed_id("enr");
export const LoginRequestId = prefixed_id("logreq");
export const OauthFlowId = prefixed_id("oflow");
export const ConnectionId = prefixed_id("conn");
export const PasskeyId = prefixed_id("pky");
export const PasskeyRequestId = prefixed_id("pkreq");
export const BundleId = prefixed_id("bundle");
export const EventId = prefixed_id("evt");

export const LegacyPlanTier = Schema.Literals(["free", "go", "pro", "ultra"]);

export const PlanExtension = Schema.Literal("adr");

export const Subscription = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("free") }),
  Schema.Struct({ kind: Schema.Literal("plus"), extensions: Schema.NonEmptyArray(PlanExtension) }),
  Schema.Struct({ kind: Schema.Literal("infinite") }),
  Schema.Struct({ kind: Schema.Literal("staff") }),
]);

export const Allowance = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("limited"), bytes: Schema.Number }),
  Schema.Struct({ kind: Schema.Literal("unlimited") }),
]);

export const Capabilities = Schema.Struct({ remote_desktop: Schema.Boolean });

export const Rfc3339 = Schema.String.check(
  Schema.makeFilter((input: string) => !Number.isNaN(Date.parse(input)) || "expected RFC 3339 timestamp"),
);

export const Base64url = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]+$/));

export const Base64url32 = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{43}$/));

export const Sha256Hex = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/));

export const JwkOkp = Schema.Struct({
  kty: Schema.Literal("OKP"),
  crv: Schema.Literal("Ed25519"),
  x: Base64url32,
});

export const ErrorEnvelope = Schema.Struct({
  error: Schema.Struct({
    code: Schema.String,
    message: Schema.String,
    request_id: Schema.optionalKey(Schema.String),
  }),
});

export const Revoked = Schema.Struct({ revoked: Schema.Boolean });

export const Email = Schema.String.check(Schema.isPattern(/^[^@\s]+@[^@\s]+\.[^@\s]+$/));

export const LoginStatus = Schema.Literals(["pending", "email_approved", "completed", "expired"]);

export const MagicRequest = Schema.Struct({
  email: Email,
  displayName: Schema.optionalKey(Schema.String),
  deviceName: Schema.optionalKey(Schema.String),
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
  status: LoginStatus,
  totp_required: Schema.Boolean,
  phone: Schema.optionalKey(Schema.Boolean),
  email: Email,
  expires_at: Rfc3339,
});

export const MagicConsumeReq = Schema.Struct({
  token: Schema.String,
  requestSecret: Schema.optionalKey(Schema.String),
});

export const MagicConsumeResp = Schema.Struct({
  request_id: LoginRequestId,
  status: LoginStatus,
  totp_required: Schema.Boolean,
  phone: Schema.optionalKey(Schema.Boolean),
});

export const MagicConfirmResp = Schema.Struct({
  status: Schema.Literal("confirmation_required"),
});

export const PhoneLogin = Schema.Struct({
  id: Schema.Union([LoginRequestId, OauthFlowId]),
  secret: Base64url32,
});

export const PhoneLoginResult = Schema.Struct({
  active: Schema.NullOr(
    Schema.Struct({
      id: Base64url32,
      label: Schema.String,
      totp_enabled: Schema.Boolean,
      state: Schema.Literals(["pending", "declined", "approved", "expired", "consumed"]),
      expires_at: Rfc3339,
    }),
  ),
});

export const MagicFinalizeReq = Schema.Struct({
  requestId: LoginRequestId,
  requestSecret: Schema.String,
  totpCode: Schema.optionalKey(Schema.String),
  recoveryCode: Schema.optionalKey(Schema.String),
  phoneApproval: Schema.optionalKey(Base64url32),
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
  phone: Schema.NullOr(Schema.String.check(Schema.isPattern(/^\+[1-9][0-9]{7,14}$/))),
});

export const ProfileNameReq = Schema.Struct({ displayName: bounded(1, 120) });

export const ProfileUsernameReq = Schema.Struct({
  username: Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9_-]{0,31}$/)),
});

export const ProfileAvatarReq = Schema.Struct({ avatar: at_most(350000) });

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
  status: Schema.Literals(["pending", "claimed", "confirmed", "expired", "voided"]),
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
  kind: Schema.Literals(["lan", "overlay", "public"]),
  address: Schema.String.check(
    Schema.makeFilter((input: string) => is_ip_literal(input) || "an IPv4 or IPv6 address literal"),
  ),
  port: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 })),
});

export const MAX_MACHINE_ENDPOINTS = 16;

export const MachineEndpointsReq = Schema.Struct({
  endpoints: Schema.Array(MachineEndpoint).check(Schema.isMaxLength(MAX_MACHINE_ENDPOINTS)),
});

export const MachineEndpointsResp = Schema.Struct({ endpoints_at: Rfc3339 });

export const MachineRenameReq = Schema.Struct({ label: bounded(1, 120) });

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

export const MachineListResp = Schema.Struct({ machines: Schema.Array(MachineInfo) });

export const RelayQuotaResp = Schema.Struct({
  plan: LegacyPlanTier,
  subscription: Subscription,
  allowance: Allowance,
  period: Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}$/)),
  bytes_used: Schema.Number,
  bytes_limit: Schema.Number,
  bytes_remaining: Schema.Number,
  resets_at: Rfc3339,
});

export const RelayTicketReq = Schema.Struct({
  machineId: Schema.optionalKey(MachineId),
  cnfPubX: Schema.optionalKey(Base64url32),
  cnfMlDsaHash: Schema.optionalKey(Sha256Hex),
});

export const RelayTicketResp = Schema.Struct({
  ticket: Schema.String,
  expires_at: Rfc3339,
  relay_url: Schema.String,
  quota: RelayQuotaResp,
});

export const RelayPeerReq = Schema.Struct({
  cnfPubX: Base64url32,
  cnfMlDsaHash: Schema.optionalKey(Sha256Hex),
  directTicketHash: Schema.optional(Sha256Hex),
});

export const RelayPeerResp = Schema.Struct({
  account_id: AccountId,
  plus: Schema.Boolean,
  capabilities: Capabilities,
});

export const RelayAdmitReq = Schema.Struct({
  ticket: bounded(10, 256),
  accountId: AccountId,
  machineId: MachineId,
});

export const RelayAdmitResp = Schema.Struct({
  account_id: AccountId,
  machine_id: MachineId,
  role: Schema.Literals(["client", "forge"]),
  cnf_pub_x: Base64url32,
  quota_remaining_bytes: Schema.Number,
  allowance: Allowance,
});

export const RelayUsageReq = Schema.Struct({
  accountId: AccountId,
  deltaBytes: Schema.Number,
});

export const McpServer = Schema.Struct({
  name: bounded(1, 120),
  command: Schema.optionalKey(at_most(500)),
  args: Schema.optionalKey(Schema.Array(at_most(500))),
  url: Schema.optionalKey(at_most(2000)),
});

export const SkillFile = Schema.Struct({
  path: bounded(1, 256),
  contentBase64: Base64url,
  sha256: Sha256Hex,
});

export const SkillFileResp = Schema.Struct({
  path: bounded(1, 256),
  content_base64: Base64url,
  sha256: Sha256Hex,
});

const skill_files = <F extends Schema.Top>(file: F) =>
  Schema.Struct({ files: Schema.Array(file).check(Schema.isMinLength(1), Schema.isMaxLength(64)) });

export const SkillRef = Schema.Struct({
  name: bounded(1, 120),
  source: bounded(1, 2000),
  version: Schema.optionalKey(at_most(60)),
  bundle: Schema.optionalKey(skill_files(SkillFile)),
});

export const SkillRefResp = Schema.Struct({
  name: bounded(1, 120),
  source: bounded(1, 2000),
  version: Schema.optionalKey(at_most(60)),
  bundle: Schema.optionalKey(skill_files(SkillFileResp)),
});

const preference = Schema.optionalKey(at_most(131072));
const toggle = Schema.optionalKey(Schema.Literals(["true", "false"]));

export const FleetPreferences = Schema.Struct({
  skill_states: preference,
  mcp_endpoints: preference,
  claude_enabled: preference,
  codex_enabled: preference,
  opencode_enabled: preference,
  antigravity_enabled: preference,
  claude_code_mode: preference,
  codex_code_mode: preference,
  codex_background_compaction: preference,
  opencode_code_mode: preference,
  hide_bad_model_options: preference,
  model_customizations: preference,
  suggestions: preference,
  you_should_know: preference,
  summary_titles: preference,
  continue_after_restart: preference,
  retry_when_overloaded: preference,
  continue_after_usage_limit: preference,
  curated_models: preference,
  show_all_models: preference,
  notifications: preference,
  cache_warnings: preference,
  remote_desktops: preference,
  lower_refresh_rate: preference,
  theme: preference,
  onboarding_complete: Schema.optionalKey(Schema.Literal("true")),
  voice_enabled: toggle,
  speech_model: Schema.optionalKey(at_most(128)),
  telemetry: toggle,
  share_usage: preference,
  share_crashes: preference,
  speech_language: preference,
  artisan_system_prompt: preference,
  dark_mode: preference,
  browser: preference,
  font_set: preference,
  streaming_mode: preference,
  displayed_artwork: preference,
  graphics_vsync: preference,
  reduced_motion: preference,
  high_contrast: preference,
  default_engine_config: preference,
  global_prompt: preference,
  model_engine_configs: preference,
  harness_engine_configs: preference,
  model_groups: preference,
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
  globalPrompt: Schema.optionalKey(Schema.String),
});

export const EditorManifestResp = Schema.Struct({
  format: Schema.Literal("ast-editor-config/1"),
  mcp_servers: Schema.Array(McpServer),
  skills: Schema.Array(SkillRefResp),
  global_prompt: Schema.optionalKey(Schema.String),
});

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

export const ConfigStatus = Schema.Literals(["applied", "failed"]);

export const ConfigStateReq = Schema.Struct({
  bundleId: BundleId,
  status: ConfigStatus,
  detail: Schema.optionalKey(Schema.String),
});

export const ConfigStateResp = Schema.Struct({
  machine_id: MachineId,
  bundle_id: BundleId,
  status: ConfigStatus,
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
  totpCode: Schema.optionalKey(Schema.String),
});

export const DeletionStatusResp = Schema.Struct({
  status: Schema.Literals(["none", "pending", "cancelled", "done"]),
  requested_at: Schema.NullOr(Rfc3339),
  purge_after: Schema.NullOr(Rfc3339),
  completed_at: Schema.NullOr(Rfc3339),
});

export const SignInKind = Schema.Literals(["email", "google", "github"]);

export const OauthProvider = Schema.Literals(["google", "github"]);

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
  code: bounded(1, 2048),
});

export const OauthCallbackResp = Schema.Union([
  Schema.Struct({
    outcome: Schema.Literal("signed_in"),
    session_id: SessionId,
    account_id: AccountId,
    expires_at: Rfc3339,
    totp_verified: Schema.Boolean,
  }),
  Schema.Struct({
    outcome: Schema.Literal("second_factor_required"),
    phone: Schema.optionalKey(Schema.Boolean),
  }),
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
]);

export const OauthSecondFactorReq = Schema.Struct({
  flowId: OauthFlowId,
  flowSecret: Base64url,
  totpCode: Schema.optionalKey(Schema.String),
  recoveryCode: Schema.optionalKey(Schema.String),
  phoneApproval: Schema.optionalKey(Base64url32),
});

export const OauthSignupReq = Schema.Struct({
  flowId: OauthFlowId,
  flowSecret: Base64url,
  displayName: at_most(120),
});

export const DesktopGrantReq = Schema.Struct({ challenge: Base64url32 });

export const DesktopGrantResp = Schema.Struct({ code: Base64url32, expires_at: Rfc3339 });

export const DesktopRedeemReq = Schema.Struct({
  code: at_most(256),
  verifier: Base64url32,
});

const bounded_base64url = (max: number) => Base64url.check(Schema.isMaxLength(max));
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

export const PasskeyFinishReq = Schema.Struct({
  request_id: PasskeyRequestId,
  credential: PasskeyAssertion,
});

export const PasskeyStepUpReq = Schema.Struct({ totp_code: Schema.optionalKey(Schema.String) });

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

export const SignupStartReq = Schema.Struct({ email: Email.check(Schema.isMaxLength(254)) });
export const SignupStartResp = Schema.Struct({ request_id: Base64url32, expires_at: Rfc3339 });
export const SignupUsernameReq = Schema.Struct({
  request_id: Base64url32,
  username: ProfileUsernameReq.fields.username,
});
export const SignupUsernameResp = Schema.Struct({ available: Schema.Boolean });
export const SignupOptionsReq = Schema.Struct({
  request_id: Base64url32,
  display_name: ProfileNameReq.fields.displayName,
  code: Schema.String.check(Schema.isPattern(/^\d{6}$/)),
});
export const SignupFinishReq = Schema.Struct({
  request_id: PasskeyRequestId,
  username: ProfileUsernameReq.fields.username,
  credential: PasskeyAttestation,
});

export const PasskeyRegisterReq = Schema.Struct({
  request_id: PasskeyRequestId,
  name: at_most(120).check(Schema.makeFilter((input: string) => input.trim() !== "" || "a name")),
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

export const AppRequest = Schema.Struct({
  response_type: Schema.Literal("code"),
  client_id: Schema.String,
  redirect_uri: Schema.String,
  code_challenge: Base64url32,
  code_challenge_method: Schema.Literal("S256"),
  resource: Schema.optionalKey(Schema.String),
  state: Schema.optionalKey(Schema.String),
});

export const AppPreviewResp = Schema.Struct({
  name: Schema.String,
  destination: Schema.String,
  decline_url: Schema.String,
});

export const AppApproveResp = Schema.Struct({ redirect_url: Schema.String });

export const Connection = Schema.Struct({
  id: ConnectionId,
  name: Schema.String,
  created_at: Rfc3339,
  last_used_at: Schema.NullOr(Rfc3339),
});

export const ConnectionListResp = Schema.Struct({ connections: Schema.Array(Connection) });

export const RemoteApproveReq = Schema.Struct({ challenge: Base64url32 });

export const RemoteApproveResp = Schema.Struct({ expires_at: Rfc3339 });

export const SignInMethod = Schema.Struct({ kind: SignInKind, created_at: Rfc3339 });

export const SignInMethodsResp = Schema.Struct({ email: Email, legacy_email: Schema.optionalKey(Schema.Boolean), methods: Schema.Array(SignInMethod) });

export const SignInMethodRemoveReq = Schema.Struct({
  totpCode: Schema.optionalKey(Schema.String),
});

export const VersionResp = Schema.Struct({
  api: Schema.String,
  contracts: Schema.String,
  openapi: Schema.String,
});

export type AccountId = typeof AccountId.Type;
export type MachineId = typeof MachineId.Type;
export type LegacyPlanTier = typeof LegacyPlanTier.Type;
export type PlanExtension = typeof PlanExtension.Type;
export type Subscription = typeof Subscription.Type;
export type Allowance = typeof Allowance.Type;
export type Capabilities = typeof Capabilities.Type;
export type JwkOkp = typeof JwkOkp.Type;
export type LoginStatus = typeof LoginStatus.Type;
export type MagicRequestResp = typeof MagicRequestResp.Type;
export type MagicStatusResp = typeof MagicStatusResp.Type;
export type MagicConsumeResp = typeof MagicConsumeResp.Type;
export type PhoneLoginResult = typeof PhoneLoginResult.Type;
export type MagicFinalizeReq = typeof MagicFinalizeReq.Type;
export type MagicFinalizeResp = typeof MagicFinalizeResp.Type;
export type TotpEnrollResp = typeof TotpEnrollResp.Type;
export type SessionInfo = typeof SessionInfo.Type;
export type SessionListResp = typeof SessionListResp.Type;
export type SignedInAccount = typeof SignedInAccount.Type;
export type ProfileResp = typeof ProfileResp.Type;
export type MeResp = typeof MeResp.Type;
export type MachineEndpoint = typeof MachineEndpoint.Type;
export type MachineInfo = typeof MachineInfo.Type;
export type MachineListResp = typeof MachineListResp.Type;
export type RelayQuotaResp = typeof RelayQuotaResp.Type;
export type SkillFile = typeof SkillFile.Type;
export type SkillFileResp = typeof SkillFileResp.Type;
export type FleetPreferences = typeof FleetPreferences.Type;
export type FleetState = typeof FleetState.Type;
export type EditorManifest = typeof EditorManifest.Type;
export type EditorManifestResp = typeof EditorManifestResp.Type;
export type BundleInfo = typeof BundleInfo.Type;
export type BundleLatestResp = typeof BundleLatestResp.Type;
export type ConfigStateResp = typeof ConfigStateResp.Type;
export type ActivityEvent = typeof ActivityEvent.Type;
export type ActivityResp = typeof ActivityResp.Type;
export type DeletionStatusResp = typeof DeletionStatusResp.Type;
export type SignInKind = typeof SignInKind.Type;
export type OauthProvider = typeof OauthProvider.Type;
export type OauthStartResp = typeof OauthStartResp.Type;
export type OauthCallbackResp = typeof OauthCallbackResp.Type;
export type DesktopGrantResp = typeof DesktopGrantResp.Type;
export type SignupStartResp = typeof SignupStartResp.Type;
export type SignupOptionsReq = typeof SignupOptionsReq.Type;
export type SignupFinishReq = typeof SignupFinishReq.Type;
export type PasskeyOptionsResp = typeof PasskeyOptionsResp.Type;
export type PasskeyRegisterOptionsResp = typeof PasskeyRegisterOptionsResp.Type;
export type PasskeyAssertion = typeof PasskeyAssertion.Type;
export type PasskeyAttestation = typeof PasskeyAttestation.Type;
export type Passkey = typeof Passkey.Type;
export type AppRequest = typeof AppRequest.Type;
export type AppPreviewResp = typeof AppPreviewResp.Type;
export type Connection = typeof Connection.Type;
export type PasskeyListResp = typeof PasskeyListResp.Type;
export type SignInMethodsResp = typeof SignInMethodsResp.Type;
export type VersionResp = typeof VersionResp.Type;
