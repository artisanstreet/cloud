import { router as passwords_router } from "../products/passwords/router.ts";
import { Effect } from "effect";
import * as HttpRouter from "@effect/platform/HttpRouter";
import { router as meta_router } from "../handlers/meta.ts";
import { router as magic_router } from "../handlers/auth/magic.ts";
import { router as oauth_router } from "../handlers/auth/oauth.ts";
import { router as signup_router } from "../handlers/auth/signup.ts";
import { router as passkey_sign_in_router } from "../handlers/auth/passkey.ts";
import { router as desktop_router } from "../handlers/auth/desktop.ts";
import { router as sign_in_router } from "../handlers/sign-in.ts";
import { router as passkeys_router } from "../handlers/passkeys.ts";
import { router as profile_router } from "../handlers/profile.ts";
import { router as totp_router } from "../handlers/auth/totp.ts";
import { router as sessions_router } from "../handlers/auth/sessions.ts";
import { router as machines_router } from "../handlers/machines.ts";
import { router as relay_router } from "../handlers/relay.ts";
import { router as credentials_router } from "../products/editor/handlers/credentials.ts";
import { router as push_router } from "../products/editor/handlers/push.ts";
import { router as settings_router } from "../products/editor/handlers/settings.ts";
import { router as config_router } from "../products/editor/handlers/config.ts";
import { router as telemetry_router } from "../handlers/telemetry.ts";
import { router as connections_router } from "../products/editor/handlers/connections.ts";
import { router as account_router } from "../handlers/account.ts";

const editor_router = HttpRouter.empty.pipe(
  HttpRouter.concat(config_router),
  HttpRouter.concat(credentials_router),
  HttpRouter.concat(settings_router),
  HttpRouter.concat(connections_router),
  HttpRouter.concat(push_router),
);

export const base_router = HttpRouter.empty.pipe(
  HttpRouter.concat(meta_router),
  HttpRouter.concat(magic_router),
  HttpRouter.concat(oauth_router),
  HttpRouter.concat(passkey_sign_in_router),
  HttpRouter.concat(signup_router),
  HttpRouter.concat(desktop_router),
  HttpRouter.concat(totp_router),
  HttpRouter.concat(sessions_router),
  HttpRouter.concat(machines_router),
  HttpRouter.concat(relay_router),
  HttpRouter.concat(editor_router),
  HttpRouter.concat(account_router),
  HttpRouter.concat(sign_in_router),
  HttpRouter.concat(passkeys_router),
  HttpRouter.concat(profile_router),
  HttpRouter.concat(passwords_router),
  HttpRouter.concat(telemetry_router),
);

export const compiled_app = Effect.runSync(HttpRouter.toHttpApp(base_router));
