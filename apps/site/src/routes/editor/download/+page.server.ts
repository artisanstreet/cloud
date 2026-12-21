import { landing_data } from "../../../lib/landing/data.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = landing_data;
