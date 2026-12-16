import { Match } from "effect";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = ({ cookies }) => ({
  theme: Match.value(cookies.get("landing_theme")).pipe(
    Match.when("dark", () => "dark" as const),
    Match.when("light", () => "light" as const),
    Match.orElse(() => "system" as const),
  ),
});
