import { Effect, Layer, Option } from "effect";
import { FetchHttpClient } from "@effect/platform";
import type { AppEnv, Db, R2Like } from "../db.ts";
import { AppConfigTag, config_from_env, DbTag, TxTag, type TxRunner } from "../services/deps.ts";
import { MailLive, MailTag, mail_cloudflare_live, type Mail, type SendEmailBinding } from "../services/mail.ts";
import { internal } from "../errors.ts";
import { StorageTag } from "../services/storage.ts";
import { OauthLive, OauthTag, type OauthClient } from "../services/oauth.ts";
import { TelemetrySinkLive, TelemetrySinkTag, type TelemetrySink } from "../services/telemetry.ts";
import { relay_mcp_fetcher, relay_mcp_noop, RelayMcpTag } from "../services/relay-mcp.ts";
import { relay_kick_fetcher, relay_kick_noop, RelayKickTag, type RelayFetcher } from "../services/relay.ts";

export type { RelayFetcher };

const relay_over_http: RelayFetcher = { fetch: (input, init) => fetch(input, init) };
const RELAY_BINDING_ORIGIN = "https://relay.internal";

export interface RequestContext {
  readonly db: Db;
  readonly env: AppEnv;
  readonly mailer: "log" | "resend" | "cloudflare";
  readonly resend_api_key?: string;
  readonly send_email?: SendEmailBinding;
  readonly relay_fetcher?: RelayFetcher;
  readonly r2: R2Like;
  readonly tx_runner: TxRunner;
  readonly mail_sink?: (m: { to: string; subject: string; text: string; confirm_url: string }) => void;
  readonly now?: () => number;
  readonly oauth?: OauthClient;
  readonly telemetry_sink?: TelemetrySink;
}

export type ServiceEnv = DbTag | AppConfigTag | MailTag | StorageTag | TxTag | OauthTag | RelayKickTag | RelayMcpTag | TelemetrySinkTag;

export function make_service_layers(ctx: RequestContext): Layer.Layer<ServiceEnv, never, never> {
  const combined_vars: Record<string, string | undefined> = {
    ...ctx.env.vars,
    ...(ctx.env.admin_token && !ctx.env.vars.CORE_ADMIN_TOKEN ? { CORE_ADMIN_TOKEN: ctx.env.admin_token } : {}),
    ...(ctx.resend_api_key && !ctx.env.vars.RESEND_API_KEY ? { RESEND_API_KEY: ctx.resend_api_key } : {}),
  };
  const cfg = config_from_env(combined_vars, ctx.now);
  const db_layer = Layer.succeed(DbTag, { db: ctx.db });
  const config_layer = Layer.succeed(AppConfigTag, cfg);
  const tx_layer = Layer.succeed(TxTag, ctx.tx_runner);
  const storage_layer = Layer.succeed(StorageTag, { r2: ctx.r2 });
  const oauth_layer = ctx.oauth
    ? Layer.succeed(OauthTag, ctx.oauth)
    : OauthLive.pipe(Layer.provide(Layer.mergeAll(config_layer, FetchHttpClient.layer)));
  const relay_link = Option.fromNullable(cfg.relay_internal_token).pipe(
    Option.flatMap((token) =>
      Option.fromNullable(ctx.relay_fetcher).pipe(
        Option.map((fetcher) => ({ fetcher, origin: cfg.relay_origin ?? RELAY_BINDING_ORIGIN, token })),
        Option.orElse(() =>
          Option.fromNullable(cfg.relay_origin).pipe(Option.map((origin) => ({ fetcher: relay_over_http, origin, token }))),
        ),
      ),
    ),
  );
  const relay_layer = Option.match(relay_link, {
    onNone: () => Layer.merge(relay_kick_noop, relay_mcp_noop),
    onSome: ({ fetcher, origin, token }) =>
      Layer.merge(relay_kick_fetcher(fetcher, origin, token), relay_mcp_fetcher(fetcher, origin, token)),
  });
  const telemetry_layer = ctx.telemetry_sink
    ? Layer.succeed(TelemetrySinkTag, ctx.telemetry_sink)
    : TelemetrySinkLive.pipe(Layer.provide(FetchHttpClient.layer));
  if (ctx.mail_sink) {
    const sink = ctx.mail_sink;
    const mem_layer = Layer.succeed(MailTag, {
      send: (m: Mail) => Effect.sync(() => void sink(m)),
    });
    return Layer.mergeAll(db_layer, config_layer, tx_layer, storage_layer, mem_layer, oauth_layer, relay_layer, telemetry_layer);
  }
  if (cfg.mailer === "cloudflare") {
    if (!ctx.send_email) {
      const missing_binding = Layer.succeed(MailTag, {
        send: (_m: Mail) => Effect.fail(internal("mail delivery failed")),
      });
      return Layer.mergeAll(db_layer, config_layer, tx_layer, storage_layer, missing_binding, oauth_layer, relay_layer, telemetry_layer);
    }
    const mail_layer = mail_cloudflare_live(ctx.send_email).pipe(Layer.provide(config_layer));
    return Layer.mergeAll(db_layer, config_layer, tx_layer, storage_layer, mail_layer, oauth_layer, relay_layer, telemetry_layer);
  }
  const mail_layer = MailLive.pipe(Layer.provide(Layer.mergeAll(config_layer, FetchHttpClient.layer)));
  return Layer.mergeAll(db_layer, config_layer, tx_layer, storage_layer, mail_layer, oauth_layer, relay_layer, telemetry_layer);
}
