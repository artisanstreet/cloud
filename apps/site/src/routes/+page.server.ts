import { editor_download } from "../lib/landing/download.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = ({ cookies, request }) => ({
  dark: cookies.get("landing_theme") === "dark",
  download: editor_download(request.headers.get("user-agent")),
});
