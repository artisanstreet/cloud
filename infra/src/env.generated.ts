import * as Config from "effect/Config";
import * as Redacted from "effect/Redacted";

const redacted = (key: string) => Config.map(Config.String(key), Redacted.make);

export const config = Config.all({
  AST_SITE_ORIGIN: Config.String("AST_SITE_ORIGIN"),
  AST_CORE_ORIGIN: Config.String("AST_CORE_ORIGIN"),
  AST_RELAY_ORIGIN: Config.String("AST_RELAY_ORIGIN"),
  AST_EDITOR_ORIGIN: Config.String("AST_EDITOR_ORIGIN"),
  AST_CORE_DATABASE_URL: redacted("AST_CORE_DATABASE_URL"),
  CORE_MASTER_KEY: redacted("CORE_MASTER_KEY"),
  CORE_ADMIN_TOKEN: redacted("CORE_ADMIN_TOKEN"),
  RELAY_INTERNAL_TOKEN: redacted("RELAY_INTERNAL_TOKEN"),
  MAIL_FROM: Config.String("MAIL_FROM"),
  MAIL_FROM_NAME: Config.option(Config.String("MAIL_FROM_NAME")),
  CORE_PASSKEY_RP_ID: Config.option(Config.String("CORE_PASSKEY_RP_ID")),
  CORE_PASSKEY_ORIGINS: Config.option(Config.String("CORE_PASSKEY_ORIGINS")),
  APPLE_TEAM_ID: Config.option(Config.String("APPLE_TEAM_ID")),
  EDITOR_APNS_KEY_ID: Config.option(Config.String("EDITOR_APNS_KEY_ID")),
  EDITOR_APNS_PRIVATE_KEY: Config.option(redacted("EDITOR_APNS_PRIVATE_KEY")),
  EDITOR_VAPID_PUBLIC_KEY: Config.option(Config.String("EDITOR_VAPID_PUBLIC_KEY")),
  EDITOR_VAPID_PRIVATE_KEY: Config.option(redacted("EDITOR_VAPID_PRIVATE_KEY")),
  EDITOR_VAPID_SUBJECT: Config.option(Config.String("EDITOR_VAPID_SUBJECT")),
  GOOGLE_CLIENT_ID: Config.option(Config.String("GOOGLE_CLIENT_ID")),
  GOOGLE_CLIENT_SECRET: Config.option(redacted("GOOGLE_CLIENT_SECRET")),
  GITHUB_CLIENT_ID: Config.option(Config.String("GITHUB_CLIENT_ID")),
  GITHUB_CLIENT_SECRET: Config.option(redacted("GITHUB_CLIENT_SECRET")),
});
