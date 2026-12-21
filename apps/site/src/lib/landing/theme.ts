import { Effect } from "effect";

export const remember_theme = (dark: boolean) =>
  Effect.runSync(
    Effect.ignore(
      Effect.try(() => {
        document.cookie = `landing_theme=${dark ? "dark" : "light"}; Path=/; Max-Age=31536000; SameSite=Lax`;
      }),
    ),
  );
