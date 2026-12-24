import { Data, Option } from "effect";
import { ApiFailure, TransportFailure } from "@artisanstreet/core-client";
import { Approval } from "./approve.ts";
import { FinishProblem, Flow } from "./flow.ts";
import { friendly_error } from "./messages.ts";
import { FinalizeTotpRequired, type LoginState } from "./state.ts";
import { Door } from "./door.ts";
import { OauthProblem, type Provider } from "./oauth.ts";
import { Way } from "./two-step.ts";
import { checked_email, EmailField, EmailProblem } from "./view.ts";

export type Scene = Data.TaggedEnum<{
  SignIn: { readonly door: Door };
  Approve: {
    readonly approval: Approval;
    readonly finish: Flow;
    readonly way: Way;
    readonly token: boolean;
  };
}>;

export const Scene = Data.taggedEnum<Scene>();

export interface Scenario {
  readonly id: string;
  readonly group: string;
  readonly label: string;
  readonly scene: Scene;
}

const email = "ada@artisan.email";

const login = (totp_required: boolean): LoginState => ({
  request_id: "debug-request",
  email,
  expires_at: "2026-10-29T12:00:00Z",
  phase: "email_approved",
  totp_required,
});

const api_failure = (status: number, message: string) =>
  new ApiFailure({ status, code: "debug", message, request_id: "debug-request" });

const sign_in = (group: string, id: string, label: string, door: Door): Scenario => ({
  id: `sign-in/${id}`,
  group,
  label,
  scene: Scene.SignIn({ door }),
});

const approve = (
  group: string,
  id: string,
  label: string,
  approval: Approval,
  options: { finish?: Flow; way?: Way; token?: boolean } = {},
): Scenario => ({
  id: `approve/${id}`,
  group,
  label,
  scene: Scene.Approve({
    approval,
    finish: options.finish ?? Flow.Idle(),
    way: options.way ?? Way.Authenticator(),
    token: options.token ?? true,
  }),
});

const providers_group = "Login · providers";

const oauth_problems: ReadonlyArray<readonly [string, string, OauthProblem]> = [
  ["unavailable", "unavailable", OauthProblem.Unavailable()],
  ["denied", "cancelled", OauthProblem.Denied()],
  ["no-email", "no verified email", OauthProblem.NoVerifiedEmail()],
  ["email-taken", "email already used", OauthProblem.EmailTaken()],
];

const oauth_providers: ReadonlyArray<readonly [Provider, string]> = [
  ["google", "Google"],
  ["github", "GitHub"],
];

const oauth_scenarios: ReadonlyArray<Scenario> = oauth_providers.flatMap(([provider, name]) =>
  oauth_problems.map(([id, label, problem]) =>
    sign_in(
      providers_group,
      `${provider}-${id}`,
      `${name}: ${label}`,
      Door.ProviderFailed({ provider, problem }),
    ),
  ),
);

const login_group = "Login";
const email_group = "Sign up · email";
const approve_group = "Approve · link";
const factor_group = "Approve · second factor";
const finish_group = "Approve · finishing";

export const scenarios: ReadonlyArray<Scenario> = [
  sign_in(login_group, "ready", "Ready", Door.Ready()),
  sign_in(login_group, "passkey", "Waiting for a passkey", Door.AskingPasskey()),
  sign_in(login_group, "passkey-failed", "Passkey failed", Door.PasskeyFailed()),
  sign_in(login_group, "known-email", "Signed up before", Door.KnownEmail()),
  sign_in(login_group, "signed-in", "Signed in", Door.SignedIn()),
  sign_in(
    providers_group,
    "google-redirecting",
    "Google redirecting",
    Door.Redirecting({ provider: "google" }),
  ),
  sign_in(
    providers_group,
    "github-redirecting",
    "GitHub redirecting",
    Door.Redirecting({ provider: "github" }),
  ),
  ...oauth_scenarios,
  sign_in(email_group, "empty", "Empty", Door.Email({ field: EmailField.Empty() })),
  sign_in(email_group, "missing", "Submitted empty", Door.Email({ field: checked_email("") })),
  sign_in(
    email_group,
    "malformed",
    "Malformed email",
    Door.Email({ field: checked_email("ada@") }),
  ),
  sign_in(
    email_group,
    "malformed-long",
    "Malformed, very long address",
    Door.Email({ field: checked_email(`${"a".repeat(80)}@${"b".repeat(80)}`) }),
  ),
  sign_in(
    email_group,
    "unchecked",
    "Lookup failed",
    Door.Email({ field: EmailField.Invalid({ email, problem: EmailProblem.Unchecked() }) }),
  ),
  sign_in(email_group, "looking", "Looking up the email", Door.Looking({ email })),
  sign_in(
    "Sign up · details",
    "details",
    "Details",
    Door.SignUp({ email, request_id: "debug-request" }),
  ),
  approve(approve_group, "ready", "Ready to approve", Approval.Ready()),
  approve(approve_group, "approving", "Approving", Approval.Approving()),
  approve(approve_group, "missing-token", "Link missing its token", Approval.Ready(), {
    token: false,
  }),
  approve(approve_group, "handed", "Original tab took over", Approval.Handed()),
  approve(approve_group, "other-device", "Started on another device", Approval.OtherDevice()),
  approve(approve_group, "expired", "Link expired", Approval.Expired()),
  approve(
    approve_group,
    "failed",
    "Approval failed",
    Approval.Failed({ message: friendly_error(api_failure(429, "rate limited")) }),
  ),
  approve(
    approve_group,
    "failed-unreachable",
    "Approval, service unreachable",
    Approval.Failed({ message: friendly_error(new TransportFailure()) }),
  ),
  approve(
    factor_group,
    "same-browser",
    "Continue here, no second factor",
    Approval.SameBrowser({ login: login(false) }),
  ),
  approve(factor_group, "totp", "Authenticator code", Approval.SameBrowser({ login: login(true) })),
  approve(factor_group, "recovery", "Recovery code", Approval.SameBrowser({ login: login(true) }), {
    way: Way.Recovery(),
  }),
  approve(
    factor_group,
    "totp-error",
    "Authenticator code missing",
    Approval.SameBrowser({ login: login(true) }),
    {
      finish: Flow.Approved({
        login: login(true),
        error: Option.some(
          FinishProblem.Failed({ message: friendly_error(new FinalizeTotpRequired()) }),
        ),
      }),
    },
  ),
  approve(
    factor_group,
    "recovery-error",
    "Recovery code rejected",
    Approval.SameBrowser({ login: login(true) }),
    {
      way: Way.Recovery(),
      finish: Flow.Approved({
        login: login(true),
        error: Option.some(FinishProblem.CodeRejected()),
      }),
    },
  ),
  approve(finish_group, "finishing", "Finishing", Approval.SameBrowser({ login: login(false) }), {
    finish: Flow.Finishing({ login: login(false) }),
  }),
  approve(
    finish_group,
    "finishing-totp",
    "Finishing with a code",
    Approval.SameBrowser({ login: login(true) }),
    { finish: Flow.Finishing({ login: login(true) }) },
  ),
  approve(
    finish_group,
    "finish-failed",
    "Finish failed",
    Approval.SameBrowser({ login: login(false) }),
    {
      finish: Flow.Approved({
        login: login(false),
        error: Option.some(
          FinishProblem.Failed({ message: friendly_error(new TransportFailure()) }),
        ),
      }),
    },
  ),
  approve(
    finish_group,
    "signed-in",
    "Signed in, redirecting",
    Approval.SameBrowser({ login: login(false) }),
    { finish: Flow.SignedIn({ destination: "https://artisan.st/dashboard" }) },
  ),
];
