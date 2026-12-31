import * as A from "./connections.ts";
import * as E from "./editor/credentials.ts";
import * as S from "./editor/settings.ts";
import * as Push from "./editor/push.ts";
import * as P from "./passwords.ts";
import { Schema } from "effect";
import * as T from "./telemetry.ts";
import * as C from "./v1.ts";

export type AnySchema = Schema.Schema<any, any, never>;

export interface RouteDef {
  readonly method: "GET" | "POST";
  readonly path: `/${string}`;
  readonly summary: string;
  readonly tags: string[];
  readonly auth: "none" | "session" | "machine" | "either" | "passwords" | "admin" | "internal";
  readonly request_schema?: AnySchema;
  readonly response_schema: AnySchema;
}

export const ROUTES: RouteDef[] = [];
const reg = <R extends RouteDef>(r: R): R => {
  ROUTES.push(r);
  return r;
};

export const R = {
  credentials_list: reg({ method: "POST", path: "/v1/editor/credentials/list", summary: "List engine credential revisions for this computer’s account", tags: ["editor"], auth: "machine", request_schema: E.List, response_schema: E.Catalog }),
  credentials_key: reg({ method: "POST", path: "/v1/editor/credentials/key", summary: "Unlock this account’s engine credentials on an enrolled computer", tags: ["editor"], auth: "machine", request_schema: E.List, response_schema: E.Key }),
  credentials_read: reg({ method: "POST", path: "/v1/editor/credentials/read", summary: "Restore one current engine credential on an enrolled computer", tags: ["editor"], auth: "machine", request_schema: E.Read, response_schema: E.Released }),
  credentials_write: reg({ method: "POST", path: "/v1/editor/credentials/write", summary: "Save, rotate or remove a managed engine login", tags: ["editor"], auth: "machine", request_schema: E.Write, response_schema: E.Receipt }),
  credentials_renew: reg({ method: "POST", path: "/v1/editor/credentials/renew", summary: "Reserve the renewal of one engine credential revision for this computer", tags: ["editor"], auth: "machine", request_schema: E.Read, response_schema: E.Lease }),
  push_providers: reg({ method: "GET", path: "/v1/editor/push", summary: "Discover notification providers for this Editor", tags: ["editor"], auth: "session", response_schema: Push.Providers }),
  push_register: reg({ method: "POST", path: "/v1/editor/push", summary: "Enable or disable notifications on this session", tags: ["editor"], auth: "session", request_schema: Push.Registration, response_schema: Push.Accepted }),
  push_status: reg({ method: "POST", path: "/v1/editor/push/status", summary: "Check for active notification recipients without sending a thread identifier", tags: ["editor"], auth: "machine", request_schema: Push.Check, response_schema: Push.Status }),
  push_notify: reg({ method: "POST", path: "/v1/editor/push/notify", summary: "Send an enrolled computer’s thread alert to this account’s devices", tags: ["editor"], auth: "machine", request_schema: Push.Alert, response_schema: Push.Accepted }),
  settings_key: reg({ method: "POST", path: "/v1/editor/settings/key", summary: "Unlock this account’s settings on an enrolled computer", tags: ["editor"], auth: "machine", request_schema: S.Unlock, response_schema: S.Key }),
  settings_pull: reg({ method: "POST", path: "/v1/editor/settings/pull", summary: "Read account settings changed after a revision", tags: ["editor"], auth: "machine", request_schema: S.Pull, response_schema: S.Changes }),
  settings_push: reg({ method: "POST", path: "/v1/editor/settings/push", summary: "Save or remove account settings from an enrolled computer", tags: ["editor"], auth: "machine", request_schema: S.Push, response_schema: S.Pushed }),
  passwords_account: reg({ method: "GET", path: "/v1/passwords/account", summary: "Retrieve the signed-in Artisan account and Passwords fingerprint", tags: ["passwords"], auth: "session", response_schema: P.Account }),
  passwords_enroll: reg({ method: "POST", path: "/v1/passwords/enroll", summary: "Register a Passwords identity or recover a device", tags: ["passwords"], auth: "session", request_schema: P.Enroll, response_schema: P.Receipt }),
  passwords_authorize: reg({ method: "POST", path: "/v1/passwords/authorize", summary: "Approve a Passwords client for this signed-in account", tags: ["passwords"], auth: "session", request_schema: P.Authorization, response_schema: P.Lookup }),
  passwords_approved: reg({ method: "POST", path: "/v1/passwords/approved", summary: "Check a device-bound sync approval", tags: ["passwords"], auth: "none", request_schema: P.Linking, response_schema: P.Approval }),
  passwords_connect: reg({ method: "POST", path: "/v1/passwords/connect", summary: "Use a sync approval with a signed device enrollment", tags: ["passwords"], auth: "none", request_schema: P.Connect, response_schema: P.Receipt }),
  passwords_phone: reg({ method: "GET", path: "/v1/passwords/phone", summary: "Check for a phone approval on this device", tags: ["passwords"], auth: "passwords", response_schema: P.Phone }),
  passwords_phone_setup: reg({ method: "POST", path: "/v1/passwords/phone-setup", summary: "Ask a linked phone to enable or disable sign-in approval", tags: ["passwords"], auth: "session", request_schema: P.PhoneSetup, response_schema: P.Progress }),
  passwords_phone_progress: reg({ method: "POST", path: "/v1/passwords/phone-progress", summary: "Check progress on a phone enrollment or removal", tags: ["passwords"], auth: "session", request_schema: P.Lookup, response_schema: P.Progress }),
  passwords_phone_answer: reg({ method: "POST", path: "/v1/passwords/phone-answer", summary: "Answer a phone challenge with a biometric signature or decline it", tags: ["passwords"], auth: "passwords", request_schema: P.PhoneAnswer, response_schema: P.Lookup }),
  phone_sign_in: reg({ method: "POST", path: "/v1/auth/phone", summary: "Request or check a phone approval for a confirmed sign-in", tags: ["auth"], auth: "none", request_schema: P.PhoneLogin, response_schema: P.PhoneLoginResult }),
  passwords_status: reg({ method: "GET", path: "/v1/passwords/status", summary: "List authorized vault revisions and enrolled devices", tags: ["passwords"], auth: "passwords", response_schema: P.Status }),
  passwords_revoke: reg({ method: "POST", path: "/v1/passwords/revoke", summary: "Revoke a Passwords device", tags: ["passwords"], auth: "passwords", request_schema: P.Target, response_schema: P.Receipt }),
  passwords_profile: reg({ method: "POST", path: "/v1/passwords/profile", summary: "Resolve a member by verified sharing fingerprint", tags: ["passwords"], auth: "passwords", request_schema: P.Lookup, response_schema: P.Profile }),
  passwords_read: reg({ method: "POST", path: "/v1/passwords/read", summary: "Read an encrypted vault revision", tags: ["passwords"], auth: "passwords", request_schema: P.Target, response_schema: P.Packet }),
  passwords_transfer: reg({ method: "POST", path: "/v1/passwords/transfer", summary: "Publish both signed vault revisions in a single transaction", tags: ["passwords"], auth: "passwords", request_schema: P.Transfer, response_schema: P.Transferred }),
  passwords_write: reg({ method: "POST", path: "/v1/passwords/write", summary: "Publish a signed vault revision atomically", tags: ["passwords"], auth: "passwords", request_schema: P.Write, response_schema: P.Receipt }),
  passwords_deletion: reg({ method: "POST", path: "/v1/passwords/deletion", summary: "Read signed deletion proof for an owned vault", tags: ["passwords"], auth: "passwords", request_schema: P.Target, response_schema: P.Deletion }),
  passwords_remove: reg({ method: "POST", path: "/v1/passwords/remove", summary: "Delete an owned vault at a specific revision", tags: ["passwords"], auth: "passwords", request_schema: P.Remove, response_schema: P.Receipt }),
  passwords_exchange: reg({ method: "POST", path: "/v1/passwords/exchange", summary: "Request a five-minute encrypted handoff", tags: ["passwords"], auth: "none", request_schema: P.Exchange, response_schema: P.Lookup }),
  passwords_request: reg({ method: "POST", path: "/v1/passwords/request", summary: "Review a pending handoff", tags: ["passwords"], auth: "passwords", request_schema: P.Lookup, response_schema: P.Exchange }),
  passwords_decide: reg({ method: "POST", path: "/v1/passwords/decide", summary: "Approve or deny a pending handoff", tags: ["passwords"], auth: "passwords", request_schema: P.Decision, response_schema: P.Lookup }),
  passwords_release: reg({ method: "POST", path: "/v1/passwords/release", summary: "Fetch an encrypted, expiring project environment", tags: ["passwords"], auth: "none", request_schema: P.Claim, response_schema: P.Release }),
  passwords_waiting: reg({ method: "POST", path: "/v1/passwords/waiting", summary: "Find pending actions for a paired agent channel", tags: ["passwords"], auth: "passwords", request_schema: P.Mailbox, response_schema: P.Waiting }),
  passwords_poll: reg({ method: "POST", path: "/v1/passwords/poll", summary: "Receive a one-time encrypted response", tags: ["passwords"], auth: "none", request_schema: P.Poll, response_schema: P.Reply }),
  version: reg({ method: "GET", path: "/v1/version", summary: "Protocol version", tags: ["meta"], auth: "none", response_schema: C.VersionResp }),
  telemetry: reg({ method: "POST", path: "/v1/telemetry", summary: "Forward opted-in usage events and crash reports", tags: ["telemetry"], auth: "none", request_schema: T.TelemetryBatch, response_schema: T.TelemetryReceipt }),
  mcp_client_document: reg({ method: "GET", path: "/.well-known/mcp-client.json", summary: "OAuth client metadata that identifies Artisan to MCP servers", tags: ["meta"], auth: "none", response_schema: C.McpClientDocument }),
  openapi: reg({ method: "GET", path: "/v1/openapi.json", summary: "Machine-readable contracts", tags: ["meta"], auth: "none", response_schema: Schema.Unknown }),
  magic_request: reg({ method: "POST", path: "/v1/auth/magic/request", summary: "Request magic link", tags: ["auth"], auth: "none", request_schema: C.MagicRequest, response_schema: C.MagicRequestResp }),
  magic_status: reg({ method: "POST", path: "/v1/auth/magic/status", summary: "Poll login request", tags: ["auth"], auth: "none", request_schema: C.MagicStatusReq, response_schema: C.MagicStatusResp }),
  magic_consume: reg({ method: "POST", path: "/v1/auth/magic/consume", summary: "Approve from email", tags: ["auth"], auth: "none", request_schema: C.MagicConsumeReq, response_schema: C.MagicConsumeResp }),
  magic_confirm: reg({ method: "GET", path: "/v1/auth/magic/confirm", summary: "Inspect magic link", tags: ["auth"], auth: "none", response_schema: C.MagicConfirmResp }),
  magic_finalize: reg({ method: "POST", path: "/v1/auth/magic/finalize", summary: "Complete sign-in", tags: ["auth"], auth: "none", request_schema: C.MagicFinalizeReq, response_schema: C.MagicFinalizeResp }),
  oauth_start: reg({ method: "POST", path: "/v1/auth/oauth/start", summary: "Start Google/GitHub sign-in", tags: ["auth"], auth: "none", request_schema: C.OauthStartReq, response_schema: C.OauthStartResp }),
  oauth_callback: reg({ method: "POST", path: "/v1/auth/oauth/callback", summary: "Complete provider redirect", tags: ["auth"], auth: "none", request_schema: C.OauthCallbackReq, response_schema: C.OauthCallbackResp }),
  oauth_second_factor: reg({ method: "POST", path: "/v1/auth/oauth/second-factor", summary: "Finish provider sign-in with a second factor", tags: ["auth"], auth: "none", request_schema: C.OauthSecondFactorReq, response_schema: C.MagicFinalizeResp }),
  oauth_signup: reg({ method: "POST", path: "/v1/auth/oauth/signup", summary: "Create account from provider profile", tags: ["auth"], auth: "none", request_schema: C.OauthSignupReq, response_schema: C.MagicFinalizeResp }),
  signup_start: reg({ method: "POST", path: "/v1/auth/signup/start", summary: "Request an email verification code", tags: ["auth"], auth: "none", request_schema: C.SignupStartReq, response_schema: C.SignupStartResp }),
  signup_username: reg({ method: "POST", path: "/v1/auth/signup/username", summary: "Check a username during registration", tags: ["auth"], auth: "none", request_schema: C.SignupUsernameReq, response_schema: C.SignupUsernameResp }),
  signup_options: reg({ method: "POST", path: "/v1/auth/signup/options", summary: "Verify email and start passkey registration", tags: ["auth"], auth: "none", request_schema: C.SignupOptionsReq, response_schema: C.PasskeyRegisterOptionsResp }),
  signup_finish: reg({ method: "POST", path: "/v1/auth/signup/finish", summary: "Create the account, passkey and session together", tags: ["auth"], auth: "none", request_schema: C.SignupFinishReq, response_schema: C.MagicFinalizeResp }),
  passkey_options: reg({ method: "POST", path: "/v1/auth/passkey/options", summary: "Start passkey sign-in", tags: ["auth"], auth: "none", response_schema: C.PasskeyOptionsResp }),
  passkey_finish: reg({ method: "POST", path: "/v1/auth/passkey/finish", summary: "Complete passkey sign-in", tags: ["auth"], auth: "none", request_schema: C.PasskeyFinishReq, response_schema: C.MagicFinalizeResp }),
  desktop_grant: reg({ method: "POST", path: "/v1/auth/desktop/grant", summary: "Issue a one-time desktop sign-in code", tags: ["auth"], auth: "session", request_schema: C.DesktopGrantReq, response_schema: C.DesktopGrantResp }),
  desktop_redeem: reg({ method: "POST", path: "/v1/auth/desktop/redeem", summary: "Redeem a desktop sign-in code", tags: ["auth"], auth: "none", request_schema: C.DesktopRedeemReq, response_schema: C.MagicFinalizeResp }),
  remote_approve: reg({ method: "POST", path: "/v1/auth/remote/approve", summary: "Approve a sign-in waiting on another device", tags: ["auth"], auth: "session", request_schema: C.RemoteApproveReq, response_schema: C.RemoteApproveResp }),
  remote_redeem: reg({ method: "POST", path: "/v1/auth/remote/redeem", summary: "Collect an approved sign-in", tags: ["auth"], auth: "none", request_schema: C.RemoteRedeemReq, response_schema: C.RemoteRedeemResp }),
  totp_enroll: reg({ method: "POST", path: "/v1/auth/totp/enroll", summary: "Start TOTP enrollment", tags: ["auth"], auth: "session", response_schema: C.TotpEnrollResp }),
  totp_verify: reg({ method: "POST", path: "/v1/auth/totp/verify", summary: "Confirm TOTP enrollment", tags: ["auth"], auth: "session", request_schema: C.TotpVerifyReq, response_schema: C.TotpVerifyResp }),
  totp_disable: reg({ method: "POST", path: "/v1/auth/totp/disable", summary: "Disable TOTP", tags: ["auth"], auth: "session", request_schema: C.TotpDisableReq, response_schema: C.TotpDisableResp }),
  me: reg({ method: "GET", path: "/v1/me", summary: "Account, plan, machines, config", tags: ["auth"], auth: "session", response_schema: C.MeResp }),
  sessions: reg({ method: "GET", path: "/v1/sessions", summary: "List sessions", tags: ["auth"], auth: "session", response_schema: C.SessionListResp }),
  logout: reg({ method: "POST", path: "/v1/sessions/current/revoke", summary: "Revoke current session", tags: ["auth"], auth: "session", response_schema: Schema.Struct({ revoked: Schema.Boolean }) }),
  signed_in_accounts: reg({ method: "GET", path: "/v1/sessions/accounts", summary: "List signed-in accounts on this browser", tags: ["auth"], auth: "none", response_schema: C.SignedInAccountsResp }),
  sessions_revoke_all: reg({ method: "POST", path: "/v1/sessions/revoke-all", summary: "Revoke all sessions", tags: ["auth"], auth: "session", response_schema: Schema.Struct({ revoked: Schema.Boolean }) }),
  session_revoke: reg({ method: "POST", path: "/v1/sessions/:id/revoke", summary: "Revoke another session", tags: ["auth"], auth: "session", response_schema: Schema.Struct({ revoked: Schema.Boolean }) }),
  account_disable: reg({ method: "POST", path: "/v1/account/disable", summary: "Disable account until sign-in", tags: ["account"], auth: "session", response_schema: Schema.Struct({ disabled: Schema.Boolean }) }),
  enroll_start: reg({ method: "POST", path: "/v1/machines/enrollments", summary: "Start Forge enrollment", tags: ["machines"], auth: "none", request_schema: C.EnrollmentStartReq, response_schema: C.EnrollmentStartResp }),
  enroll_claim: reg({ method: "POST", path: "/v1/machines/enrollments/claim", summary: "Claim enrollment into account", tags: ["machines"], auth: "session", request_schema: C.EnrollmentClaimReq, response_schema: C.EnrollmentClaimResp }),
  enroll_status: reg({ method: "GET", path: "/v1/machines/enrollments/:id/status", summary: "Poll enrollment", tags: ["machines"], auth: "machine", response_schema: C.EnrollmentStatusResp }),
  enroll_confirm: reg({ method: "POST", path: "/v1/machines/enrollments/confirm", summary: "Confirm enrollment", tags: ["machines"], auth: "machine", request_schema: C.EnrollmentConfirmReq, response_schema: C.EnrollmentConfirmResp }),
  machine_list: reg({ method: "GET", path: "/v1/machines", summary: "List account machines", tags: ["machines"], auth: "either", response_schema: C.MachineListResp }),
  machine_endpoints: reg({ method: "POST", path: "/v1/machines/self/endpoints", summary: "Publish the addresses this machine is directly reachable on", tags: ["machines"], auth: "machine", request_schema: C.MachineEndpointsReq, response_schema: C.MachineEndpointsResp }),
  machine_ml_dsa_key: reg({ method: "POST", path: "/v1/machines/self/ml-dsa-key", summary: "Register the calling machine's ML-DSA-65 key", tags: ["machines"], auth: "machine", request_schema: C.MachineMlDsaKeyReq, response_schema: C.MachineMlDsaKeyResp }),
  machine_leave: reg({ method: "POST", path: "/v1/machines/self/revoke", summary: "Take the calling machine off its account", tags: ["machines"], auth: "machine", response_schema: Schema.Struct({ revoked: Schema.Boolean }) }),
  machine_rename: reg({ method: "POST", path: "/v1/machines/:id/rename", summary: "Rename machine", tags: ["machines"], auth: "session", request_schema: C.MachineRenameReq, response_schema: C.MachineRenameResp }),
  machine_revoke: reg({ method: "POST", path: "/v1/machines/:id/revoke", summary: "Revoke machine", tags: ["machines"], auth: "session", response_schema: Schema.Struct({ revoked: Schema.Boolean }) }),
  relay_ticket: reg({ method: "POST", path: "/v1/relay/ticket", summary: "Issue opaque one-time relay admission ticket", tags: ["relay"], auth: "either", request_schema: C.RelayTicketReq, response_schema: C.RelayTicketResp }),
  relay_peer: reg({ method: "POST", path: "/v1/relay/peer", summary: "Confirm a relay client's channel key for the calling machine", tags: ["relay"], auth: "machine", request_schema: C.RelayPeerReq, response_schema: C.RelayPeerResp }),
  relay_quota: reg({ method: "GET", path: "/v1/relay/quota", summary: "Read monthly relay transfer quota", tags: ["relay"], auth: "session", response_schema: C.RelayQuotaResp }),
  relay_admit: reg({ method: "POST", path: "/internal/relay/admit", summary: "Redeem opaque relay ticket", tags: ["relay"], auth: "internal", request_schema: C.RelayAdmitReq, response_schema: C.RelayAdmitResp }),
  relay_usage: reg({ method: "POST", path: "/internal/relay/usage", summary: "Record relayed byte delta", tags: ["relay"], auth: "internal", request_schema: C.RelayUsageReq, response_schema: C.RelayQuotaResp }),
  janitor_run: reg({ method: "POST", path: "/v1/admin/janitor", summary: "Run maintenance", tags: ["admin"], auth: "admin", response_schema: Schema.Unknown }),
  plan_assign: reg({ method: "POST", path: "/v1/admin/plan", summary: "Assign a plan to an account", tags: ["admin"], auth: "admin", request_schema: C.PlanAssignReq, response_schema: C.PlanAssignResp }),
  bundle_publish: reg({ method: "POST", path: "/v1/config/bundles", summary: "Publish config bundle", tags: ["config"], auth: "session", request_schema: C.BundlePublishReq, response_schema: C.BundleInfo }),
  bundle_latest: reg({ method: "GET", path: "/v1/config/bundles/latest", summary: "Latest bundle + manifest", tags: ["config"], auth: "either", response_schema: C.BundleLatestResp }),
  bundle_manifest: reg({ method: "GET", path: "/v1/config/bundles/:version/manifest", summary: "Manifest bytes from R2", tags: ["config"], auth: "machine", response_schema: Schema.Unknown }),
  config_report: reg({ method: "POST", path: "/v1/config/state", summary: "Report applied revision", tags: ["config"], auth: "machine", request_schema: C.ConfigStateReq, response_schema: C.ConfigStateResp }),
  fleet_read: reg({ method: "GET", path: "/v1/config/fleet", summary: "Read fleet preferences", tags: ["config"], auth: "either", response_schema: C.FleetState }),
  fleet_update: reg({ method: "POST", path: "/v1/config/fleet", summary: "Merge fleet preferences", tags: ["config"], auth: "session", request_schema: C.FleetUpdate, response_schema: C.FleetState }),
  config_read: reg({ method: "GET", path: "/v1/config/state", summary: "Read machine state", tags: ["config"], auth: "session", response_schema: C.ConfigStateResp }),
  activity: reg({ method: "GET", path: "/v1/activity", summary: "Recent activity", tags: ["account"], auth: "session", response_schema: C.ActivityResp }),
  sign_in_methods: reg({ method: "GET", path: "/v1/account/sign-in-methods", summary: "List sign-in methods", tags: ["account"], auth: "session", response_schema: C.SignInMethodsResp }),
  profile: reg({ method: "GET", path: "/v1/account/profile", summary: "Read profile", tags: ["account"], auth: "session", response_schema: C.ProfileResp }),
  profile_name: reg({ method: "POST", path: "/v1/account/profile/name", summary: "Update display name", tags: ["account"], auth: "session", request_schema: C.ProfileNameReq, response_schema: C.ProfileResp }),
  profile_username: reg({ method: "POST", path: "/v1/account/profile/username", summary: "Update username", tags: ["account"], auth: "session", request_schema: C.ProfileUsernameReq, response_schema: C.ProfileResp }),
  profile_phone: reg({ method: "POST", path: "/v1/account/profile/phone", summary: "Update contact phone", tags: ["account"], auth: "session", request_schema: C.ProfilePhoneReq, response_schema: C.ProfileResp }),
  profile_avatar: reg({ method: "POST", path: "/v1/account/profile/avatar", summary: "Update avatar", tags: ["account"], auth: "session", request_schema: C.ProfileAvatarReq, response_schema: C.ProfileResp }),
  sign_in_link: reg({ method: "POST", path: "/v1/account/sign-in-methods/link", summary: "Start linking Google/GitHub", tags: ["account"], auth: "session", request_schema: C.OauthStartReq, response_schema: C.OauthStartResp }),
  sign_in_email: reg({ method: "POST", path: "/v1/account/sign-in-methods/email", summary: "Turn on email sign-in", tags: ["account"], auth: "session", response_schema: C.SignInMethodsResp }),
  sign_in_remove: reg({ method: "POST", path: "/v1/account/sign-in-methods/:kind/remove", summary: "Remove a sign-in method", tags: ["account"], auth: "session", request_schema: C.SignInMethodRemoveReq, response_schema: C.SignInMethodsResp }),
  passkey_list: reg({ method: "GET", path: "/v1/account/passkeys", summary: "List passkeys", tags: ["account"], auth: "session", response_schema: C.PasskeyListResp }),
  passkey_register_options: reg({ method: "POST", path: "/v1/account/passkeys/options", summary: "Start adding a passkey", tags: ["account"], auth: "session", request_schema: C.PasskeyStepUpReq, response_schema: C.PasskeyRegisterOptionsResp }),
  passkey_register: reg({ method: "POST", path: "/v1/account/passkeys", summary: "Add a passkey", tags: ["account"], auth: "session", request_schema: C.PasskeyRegisterReq, response_schema: C.PasskeyRegisterResp }),
  passkey_revoke: reg({ method: "POST", path: "/v1/account/passkeys/:id/revoke", summary: "Revoke a passkey", tags: ["account"], auth: "session", request_schema: C.PasskeyStepUpReq, response_schema: Schema.Struct({ revoked: Schema.Boolean }) }),
  oauth_server: reg({ method: "GET", path: "/.well-known/oauth-authorization-server", summary: "Describe how apps sign in to Artisan", tags: ["connections"], auth: "none", response_schema: A.ServerMetadata }),
  oauth_register: reg({ method: "POST", path: "/oauth/register", summary: "Register an app that wants to connect", tags: ["connections"], auth: "none", request_schema: A.RegisterReq, response_schema: A.RegisterResp }),
  oauth_token: reg({ method: "POST", path: "/oauth/token", summary: "Exchange a code or refresh token (form encoded)", tags: ["connections"], auth: "none", response_schema: A.TokenResp }),
  mcp_resource: reg({ method: "GET", path: "/v1/mcp/resource", summary: "Describe the MCP server as a protected resource", tags: ["connections"], auth: "none", response_schema: A.ResourceMetadata }),
  mcp_call: reg({ method: "POST", path: "/v1/mcp", summary: "Pass an MCP message from a connected app to one of its account's computers", tags: ["connections"], auth: "none", response_schema: Schema.Unknown }),
  connection_preview: reg({ method: "POST", path: "/v1/connections/preview", summary: "Check an app's request to connect", tags: ["connections"], auth: "session", request_schema: A.AppRequest, response_schema: A.PreviewResp }),
  connection_approve: reg({ method: "POST", path: "/v1/connections/approve", summary: "Connect an app to this account", tags: ["connections"], auth: "session", request_schema: A.AppRequest, response_schema: A.ApproveResp }),
  connection_list: reg({ method: "GET", path: "/v1/connections", summary: "List connected apps", tags: ["connections"], auth: "session", response_schema: A.ListResp }),
  connection_revoke: reg({ method: "POST", path: "/v1/connections/:id/revoke", summary: "Disconnect an app", tags: ["connections"], auth: "session", response_schema: A.RevokeResp }),
  connection_confirm: reg({ method: "POST", path: "/v1/connections/confirm", summary: "Confirm to a computer that an app is still connected to its account", tags: ["connections"], auth: "machine", request_schema: A.ConfirmReq, response_schema: A.ConfirmResp }),
  deletion_request: reg({ method: "POST", path: "/v1/account/deletion/request", summary: "Request deletion", tags: ["account"], auth: "session", request_schema: C.DeletionRequestReq, response_schema: C.DeletionStatusResp }),
  deletion_status: reg({ method: "GET", path: "/v1/account/deletion", summary: "Deletion status", tags: ["account"], auth: "session", response_schema: C.DeletionStatusResp }),
  deletion_cancel: reg({ method: "POST", path: "/v1/account/deletion/cancel", summary: "Cancel deletion", tags: ["account"], auth: "session", response_schema: C.DeletionStatusResp }),
};
