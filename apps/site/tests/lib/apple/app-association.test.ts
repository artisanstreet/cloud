import { expect, it } from "vitest";
import { app_association } from "../../../src/lib/apple/app-association.ts";

it("lists the Editor for the configured Apple team", async () => {
  const response = app_association("ABCDE12345");
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("application/json");
  expect(await response.json()).toEqual({ webcredentials: { apps: ["ABCDE12345.com.artisanstreet.editor"] } });
});

it.each(["", "replace-me"])("is missing without a valid team id (%j)", (team_id) => {
  expect(app_association(team_id).status).toBe(404);
});
