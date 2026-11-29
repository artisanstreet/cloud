import { readFile as read_file, writeFile as write_file } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { build_open_api } from "../../src/contracts/openapi.ts";

describe("emit contracts", () => {
  it("openapi matches runtime registry", async () => {
    const doc = build_open_api();
    const openapi_path = new URL("../../contracts/v1.openapi.json", import.meta.url);
    if (process.env.EMIT_CONTRACTS === "1") {
      await write_file(openapi_path, `${JSON.stringify(doc, null, 2)}\n`);
    } else {
      const committed = JSON.parse(await read_file(openapi_path, "utf8")) as unknown;
      expect(committed, "run pnpm --filter @artisanstreet/core run contracts:emit").toEqual(doc);
    }
  });
});
