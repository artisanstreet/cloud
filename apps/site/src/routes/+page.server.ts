import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = ({ cookies }) => ({
  dark: cookies.get("landing_theme") === "dark",
});
