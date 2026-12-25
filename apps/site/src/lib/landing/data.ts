import { VITE_EDITOR_ORIGIN } from "$app/env/public";
import type { RequestEvent } from "@sveltejs/kit";
import { editor_download } from "./download.ts";

export const landing_data = ({ cookies, request }: Pick<RequestEvent, "cookies" | "request">) => ({
  dark: cookies.get("landing_theme") === "dark",
  download: editor_download(request.headers.get("user-agent"), VITE_EDITOR_ORIGIN),
});

export type LandingData = ReturnType<typeof landing_data>;
