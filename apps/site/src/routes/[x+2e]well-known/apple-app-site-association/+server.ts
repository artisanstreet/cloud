import { APPLE_TEAM_ID } from "$app/env/private";
import { app_association } from "../../../lib/apple/app-association.ts";

export const GET = () => app_association(APPLE_TEAM_ID);
