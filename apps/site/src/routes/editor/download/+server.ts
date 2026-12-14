import { editor_download } from "../../../lib/landing/download.ts";
import type { RequestEvent } from "./$types";

export const GET = ({ request }: Pick<RequestEvent, "request">) =>
  new Response(null, {
    status: 302,
    headers: { Location: editor_download(request.headers.get("user-agent")).href, Vary: "User-Agent" },
  });
