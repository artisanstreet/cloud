import * as Alchemy from "alchemy";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Path from "node:path";
import { fileURLToPath as file_url_to_path } from "node:url";
import {
  bucket_name,
  cookie_domain_for,
  CORE_COMPATIBILITY_DATE,
  core_worker_name,
  EDITOR_COMPATIBILITY_DATE,
  EDITOR_MIRROR_SCHEDULE,
  editor_bucket_name,
  editor_worker_name,
  HYPERDRIVE_CACHING,
  hyperdrive_name,
  MAIL_SENDER_EMAIL,
  MAIL_SENDER_NAME,
  MAIL_SENDING_SUBDOMAIN,
  MAIL_ZONE_ID,
  normalize_origin,
  parse_postgres_url,
  POSTHOG_PROJECT_TOKEN,
  RELAY_COMPATIBILITY_DATE,
  relay_worker_name,
  STACK_NAME,
  validate_origins,
} from "./src/config.ts";
import { config as deploy_config } from "./src/env.generated.ts";

const infra_dir = Path.dirname(file_url_to_path(import.meta.url));
const repo_root = Path.resolve(infra_dir, "..");
const core_entry = Path.join(repo_root, "apps", "core", "dist", "ast_core", "index.js");
const relay_entry = Path.join(repo_root, "apps", "relay", "src", "index.ts");
const editor_entry = Path.join(repo_root, "apps", "editor", "src", "index.ts");
const cdn_entry = Path.join(repo_root, "apps", "editor", "src", "cdn.ts");
const site_root = Path.join(repo_root, "apps", "site");

const stack_program = Effect.gen(function* () {
  const { stage } = yield* Alchemy.Stack;
  const deploy_env = yield* deploy_config;

  const site_origin = yield* normalize_origin(deploy_env.AST_SITE_ORIGIN, "AST_SITE_ORIGIN");
  const core_origin = yield* normalize_origin(deploy_env.AST_CORE_ORIGIN, "AST_CORE_ORIGIN");
  const relay_origin = yield* normalize_origin(deploy_env.AST_RELAY_ORIGIN, "AST_RELAY_ORIGIN");
  const editor_origin = yield* normalize_origin(deploy_env.AST_EDITOR_ORIGIN, "AST_EDITOR_ORIGIN");
  yield* validate_origins(stage, { site: site_origin, core: core_origin, relay: relay_origin, editor: editor_origin });

  const pg_origin = yield* parse_postgres_url(Redacted.value(deploy_env.AST_CORE_DATABASE_URL));

  const bucket = yield* Cloudflare.R2.Bucket("ConfigBucket", {
    name: bucket_name(stage),
  });

  const hyperdrive = yield* Cloudflare.Hyperdrive.Connection("CoreHyperdrive", {
    name: hyperdrive_name(stage),
    origin: {
      scheme: pg_origin.scheme,
      host: pg_origin.host,
      ...(pg_origin.port !== undefined ? { port: pg_origin.port } : {}),
      database: pg_origin.database,
      user: pg_origin.user,
      password: pg_origin.password,
    },
    caching: { ...HYPERDRIVE_CACHING },
  });

  if (stage === "prod") {
    yield* Cloudflare.Worker("CdnWorker", {
      name: "ast-cdn",
      main: cdn_entry,
      compatibility: { date: EDITOR_COMPATIBILITY_DATE },
      domain: "cdn.artisan.st",
      workersDev: false as const,
    });
    yield* Cloudflare.Email.SendingSubdomain("MailSending", {
      zoneId: MAIL_ZONE_ID,
      name: MAIL_SENDING_SUBDOMAIN,
      previewEnabled: false,
    });
  }

  const email = yield* Cloudflare.Email.SendEmail("EMAIL", {
    allowedSenderAddresses: [MAIL_SENDER_EMAIL],
  });

  const mail_from_name = (Option.getOrUndefined(deploy_env.MAIL_FROM_NAME) ?? "").trim() || MAIL_SENDER_NAME;
  const passkey_rp_id = Option.getOrUndefined(deploy_env.CORE_PASSKEY_RP_ID);
  const passkey_origins = Option.getOrUndefined(deploy_env.CORE_PASSKEY_ORIGINS);
  const apple_team_id = Option.getOrUndefined(deploy_env.APPLE_TEAM_ID);
  const editor_apns_key_id = Option.getOrUndefined(deploy_env.EDITOR_APNS_KEY_ID);
  const editor_apns_private_key = Option.getOrUndefined(deploy_env.EDITOR_APNS_PRIVATE_KEY);
  const editor_vapid_public_key = Option.getOrUndefined(deploy_env.EDITOR_VAPID_PUBLIC_KEY);
  const editor_vapid_private_key = Option.getOrUndefined(deploy_env.EDITOR_VAPID_PRIVATE_KEY);
  const editor_vapid_subject = Option.getOrUndefined(deploy_env.EDITOR_VAPID_SUBJECT);
  const google_client_id = Option.getOrUndefined(deploy_env.GOOGLE_CLIENT_ID);
  const google_client_secret = Option.getOrUndefined(deploy_env.GOOGLE_CLIENT_SECRET);
  const github_client_id = Option.getOrUndefined(deploy_env.GITHUB_CLIENT_ID);
  const github_client_secret = Option.getOrUndefined(deploy_env.GITHUB_CLIENT_SECRET);

  const core = yield* Cloudflare.Worker("CoreWorker", {
    name: core_worker_name(stage),
    main: core_entry,
    bundle: false as const,
    compatibility: {
      date: CORE_COMPATIBILITY_DATE,
      flags: ["nodejs_compat"] as ["nodejs_compat"],
    },
    crons: ["0 * * * *"],
    domain: new URL(core_origin).hostname,
    workersDev: false as const,
    env: {
      CORE_ENV: "production",
      CORE_PUBLIC_BASE_URL: core_origin,
      SITE_PUBLIC_BASE_URL: site_origin,
      AUTH_PUBLIC_BASE_URL: site_origin,
      DASHBOARD_PUBLIC_BASE_URL: site_origin,
      EDITOR_PUBLIC_BASE_URL: editor_origin,
      CORE_RELAY_ORIGIN: relay_origin,
      SESSION_COOKIE_DOMAIN: cookie_domain_for(site_origin),
      MAIL_PROVIDER: "cloudflare",
      ...(stage === "prod" ? { POSTHOG_PROJECT_TOKEN } : {}),
      MAIL_FROM: deploy_env.MAIL_FROM,
      MAIL_FROM_NAME: mail_from_name,
      CORE_MASTER_KEY: deploy_env.CORE_MASTER_KEY,
      CORE_ADMIN_TOKEN: deploy_env.CORE_ADMIN_TOKEN,
      RELAY_INTERNAL_TOKEN: deploy_env.RELAY_INTERNAL_TOKEN,
      ...(apple_team_id && editor_apns_key_id && editor_apns_private_key
        ? { APPLE_TEAM_ID: apple_team_id, EDITOR_APNS_KEY_ID: editor_apns_key_id, EDITOR_APNS_PRIVATE_KEY: editor_apns_private_key }
        : {}),
      ...(editor_vapid_subject && editor_vapid_public_key && editor_vapid_private_key
        ? { EDITOR_VAPID_SUBJECT: editor_vapid_subject, EDITOR_VAPID_PUBLIC_KEY: editor_vapid_public_key, EDITOR_VAPID_PRIVATE_KEY: editor_vapid_private_key }
        : {}),
      ...(passkey_rp_id ? { CORE_PASSKEY_RP_ID: passkey_rp_id } : {}),
      ...(passkey_origins ? { CORE_PASSKEY_ORIGINS: passkey_origins } : {}),
      ...(google_client_id && google_client_secret
        ? { GOOGLE_CLIENT_ID: google_client_id, GOOGLE_CLIENT_SECRET: google_client_secret }
        : {}),
      ...(github_client_id && github_client_secret
        ? { GITHUB_CLIENT_ID: github_client_id, GITHUB_CLIENT_SECRET: github_client_secret }
        : {}),
      EMAIL: email,
      CONFIG_BUCKET: bucket,
      HYPERDRIVE: hyperdrive,
    },
  });

  const relay = yield* Cloudflare.Worker("RelayWorker", {
    name: relay_worker_name(stage),
    main: relay_entry,
    compatibility: { date: RELAY_COMPATIBILITY_DATE },
    domain: new URL(relay_origin).hostname,
    workersDev: false as const,
    env: {
      MACHINE_ROOM: Cloudflare.DurableObject("MachineRoom"),
      CORE_ORIGIN: core_origin,
      RELAY_BROWSER_ORIGINS: `${site_origin} ${editor_origin}`,
      RELAY_INTERNAL_TOKEN: deploy_env.RELAY_INTERNAL_TOKEN,
    },
  });

  const site = yield* Cloudflare.Website.SvelteKit("Site", {
    rootDir: site_root,
    domain: new URL(site_origin).hostname,
    workersDev: false as const,
    env: {
      VITE_CORE_API_URL: core_origin,
      SITE_PUBLIC_ORIGIN: site_origin,
      VITE_EDITOR_ORIGIN: editor_origin,
      ...(apple_team_id ? { APPLE_TEAM_ID: apple_team_id } : {}),
    },
    memo: {
      include: [
        "**/*",
        "../../LICENSE",
        "../../packages/ui/src/**/*",
        "../../packages/core-client/src/**/*",
        "../../packages/passwords/src/**/*",
        "../../packages/passwords/package.json",
        "../../packages/env/src/**/*",
        "../../packages/env/package.json",
        "../../packages/env/vite.config.ts",
        "../../packages/env/tsconfig.library.json",
        "../passwords/extension/**/*",
        "../passwords/src/**/*",
        "../passwords/index.html",
        "../passwords/package.json",
        "../passwords/vite.config.ts",
      ],
      lockfile: true as const,
    },
  });

  const editor_builds = yield* Cloudflare.R2.Bucket("EditorBuilds", {
    name: editor_bucket_name(stage),
  });

  const editor = yield* Cloudflare.Worker("EditorWorker", {
    name: editor_worker_name(stage),
    main: editor_entry,
    compatibility: { date: EDITOR_COMPATIBILITY_DATE },
    domain: new URL(editor_origin).hostname,
    workersDev: false as const,
    crons: [EDITOR_MIRROR_SCHEDULE],
    env: {
      EDITOR_BUCKET: editor_builds,
      CORE_ORIGIN: core_origin,
    },
  });

  return {
    stage,
    editor_url: editor.url,
    site_url: site.url,
    core_url: core.url,
    relay_url: relay.url,
    auth_url: `${site_origin}/auth`,
    dashboard_url: `${site_origin}/dashboard`,
  };
}).pipe(Effect.catchTag("InvalidDeployment", Effect.die));

export default Alchemy.Stack(
  STACK_NAME,
  { providers: Cloudflare.providers(), state: Cloudflare.state() },
  stack_program,
);
