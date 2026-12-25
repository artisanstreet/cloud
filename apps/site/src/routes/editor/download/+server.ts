import { redirect } from "@sveltejs/kit";
import { landing_data } from "../../../lib/landing/data.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = (event) => redirect(302, landing_data(event).download.href, { external: true });
