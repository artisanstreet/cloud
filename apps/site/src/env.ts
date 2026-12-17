import { Effect, Schema } from "effect";
import { DefineEnvVars } from "svelte-effect-runtime/environment";

const text = (fallback: string) =>
  Schema.String.pipe(Schema.withDecodingDefault(Effect.succeed(fallback)));

export const variables = DefineEnvVars({
  SITE_PUBLIC_ORIGIN: {
    schema: text(process.env.PORTLESS_URL ?? "https://artisan.st"),
    description: "Canonical origin of the unified website.",
  },
  APPLE_TEAM_ID: {
    schema: text(""),
    description: "Apple team that signs the iOS Editor; passkeys need it in the app association file.",
  },
  VITE_CORE_API_URL: {
    public: true,
    static: true,
    schema: text("https://api.artisan.st"),
    description: "Origin of the account API.",
  },
  VITE_EDITOR_ORIGIN: {
    public: true,
    static: true,
    schema: text("https://editor.artisan.st"),
    description: "Origin of the browser Editor, where sign-in may return to.",
  },
});
