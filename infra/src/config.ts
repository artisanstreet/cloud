import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";

export const STACK_NAME = "ast-cloud" as const;
export const SITE_PROD_ORIGIN = "https://artisan.st" as const;
export const CORE_PROD_ORIGIN = "https://api.artisan.st" as const;
export const RELAY_PROD_ORIGIN = "https://relay.editor.artisan.st" as const;
export const EDITOR_PROD_ORIGIN = "https://editor.artisan.st" as const;

export const MAIL_ZONE_ID = "6320d0c37a89c14abb9ae3d7b9d17339" as const;
export const MAIL_SENDING_SUBDOMAIN = "mail.artisan.st" as const;
export const MAIL_SENDER_EMAIL = "auth@mail.artisan.st" as const;
export const MAIL_SENDER_NAME = "Artisan Street" as const;

export const POSTHOG_PROJECT_TOKEN = "phc_Aaz8zKsh4aNkqVQRBkCzGG8GKfm7qeCt8TBYfkTA2UBN" as const;

export const CORE_COMPATIBILITY_DATE = "2026-10-01" as const;
export const RELAY_COMPATIBILITY_DATE = "2026-10-26" as const;
export const EDITOR_COMPATIBILITY_DATE = "2026-12-01" as const;
export const EDITOR_MIRROR_SCHEDULE = "*/5 * * * *" as const;
export const HYPERDRIVE_CACHING = { disabled: true } as const;

export class InvalidDeployment extends Data.TaggedError("InvalidDeployment")<{
  readonly reason: string;
}> {}

const STAGE_PATTERN = /^[a-z0-9][-_a-z0-9]*$/;

export const validate_stage = (stage: string) =>
  STAGE_PATTERN.test(stage)
    ? Effect.void
    : Effect.fail(new InvalidDeployment({ reason: `invalid stage ${JSON.stringify(stage)}` }));

export const normalize_origin = (raw: string | undefined, name: string) =>
  Effect.gen(function* () {
    const trimmed = (raw ?? "").trim().replace(/\/+$/, "");
    const url = yield* Effect.fromOption(
      Option.fromNullishOr(URL.parse(trimmed)),
      () => new InvalidDeployment({ reason: `${name} must be an absolute URL` }),
    );
    const valid =
      url.protocol === "https:" &&
      Boolean(url.hostname) &&
      !url.hostname.includes("*") &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.pathname === "/";
    if (!valid) {
      return yield* Effect.fail(
        new InvalidDeployment({ reason: `${name} must be an exact bare HTTPS origin` }),
      );
    }
    return url.origin;
  });

export interface Origins {
  readonly site: string;
  readonly core: string;
  readonly relay: string;
  readonly editor: string;
}

export const PROD_ORIGINS: Origins = {
  site: SITE_PROD_ORIGIN,
  core: CORE_PROD_ORIGIN,
  relay: RELAY_PROD_ORIGIN,
  editor: EDITOR_PROD_ORIGIN,
};

const origin_list = (origins: Origins) => [origins.site, origins.core, origins.relay, origins.editor];

export const validate_origins = (stage: string, origins: Origins) =>
  Effect.gen(function* () {
    yield* validate_stage(stage);
    const hosts = origin_list(origins).map((o) => new URL(o).hostname.toLowerCase());
    if (new Set(hosts).size !== hosts.length) {
      return yield* Effect.fail(
        new InvalidDeployment({ reason: "site, core, relay, and editor must have distinct hostnames" }),
      );
    }
    const prod = origin_list(PROD_ORIGINS);
    const matches_prod = origin_list(origins).map((origin, index) => origin === prod[index]);
    if (stage === "prod") {
      if (!matches_prod.every(Boolean)) {
        return yield* Effect.fail(
          new InvalidDeployment({ reason: "prod stage must use canonical artisan.st origins" }),
        );
      }
      return;
    }
    if (matches_prod.some(Boolean)) {
      return yield* Effect.fail(
        new InvalidDeployment({ reason: "non-prod stages must not reuse prod origins" }),
      );
    }
  });

export const cookie_domain_for = (site_origin: string): string => {
  const host = new URL(site_origin).hostname.toLowerCase();
  const parts = host.split(".");
  return parts.length >= 2 ? parts.slice(-2).join(".") : host;
};

export interface ParsedPostgresOrigin {
  readonly scheme: "postgres" | "postgresql";
  readonly host: string;
  readonly port?: number;
  readonly database: string;
  readonly user: string;
  readonly password: Redacted.Redacted<string>;
}

export const parse_postgres_url = (url_string: string): Effect.Effect<ParsedPostgresOrigin, InvalidDeployment> => {
  const parsed = Result.try(() => new URL(url_string));
  if (Result.isFailure(parsed)) {
    return Effect.fail(new InvalidDeployment({ reason: "invalid Postgres origin URL" }));
  }
  const u = parsed.success;
  const proto = u.protocol.replace(/:$/, "");
  if (proto !== "postgres" && proto !== "postgresql") {
    return Effect.fail(new InvalidDeployment({ reason: "Postgres URL scheme must be postgres or postgresql" }));
  }
  if (!u.hostname || u.username === "") {
    return Effect.fail(new InvalidDeployment({ reason: "Postgres URL missing host or user" }));
  }
  const db = decodeURIComponent(u.pathname.replace(/^\//, ""));
  if (!db || u.search || u.hash) {
    return Effect.fail(new InvalidDeployment({ reason: "Postgres URL must include only database path" }));
  }
  const port = u.port ? Number(u.port) : undefined;
  if (u.port && !Number.isInteger(port)) {
    return Effect.fail(new InvalidDeployment({ reason: "Postgres URL has invalid port" }));
  }
  return Effect.succeed({
    scheme: proto,
    host: u.hostname.toLowerCase(),
    ...(port !== undefined ? { port } : {}),
    database: db,
    user: decodeURIComponent(u.username),
    password: Redacted.make(decodeURIComponent(u.password)),
  });
};

export const bucket_name = (stage: string) => (stage === "prod" ? "ast-core-config" : `ast-core-config-${stage}`);
export const hyperdrive_name = (stage: string) => (stage === "prod" ? "ast-core-pg" : `ast-core-pg-${stage}`);
export const core_worker_name = (stage: string) => (stage === "prod" ? "ast-core" : `ast-core-${stage}`);
export const relay_worker_name = (stage: string) => (stage === "prod" ? "artisan-relay" : `artisan-relay-${stage}`);
export const editor_bucket_name = (stage: string) => (stage === "prod" ? "ast-editor-builds" : `ast-editor-builds-${stage}`);
export const editor_worker_name = (stage: string) => (stage === "prod" ? "ast-editor" : `ast-editor-${stage}`);
