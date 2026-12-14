import { Effect } from "effect";
import { afterEach, expect, it, vi } from "vitest";
import { env, read } from "../src/index.ts";

afterEach(() => {
  vi.unstubAllEnvs();
});
it("decodes only explicitly typed JSON while preserving literal text and empty strings", () => {
  vi.stubEnv("ARTISAN_ENV_JSON", '["FEATURES"]');
  vi.stubEnv("FEATURES", '{"orders":{"enabled":true}}');
  vi.stubEnv("SECRET", "0123");
  vi.stubEnv("OPTIONAL", "");
  expect(env("FEATURES")).toEqual({ orders: { enabled: true } });
  expect(env("SECRET")).toBe("0123");
  expect(env("OPTIONAL")).toBe("");
});
it("does not echo an unreadable value in failures", async () => {
  vi.stubEnv("ARTISAN_ENV_JSON", '["FEATURES"]');
  vi.stubEnv("FEATURES", "sensitive invalid input");
  const error = await Effect.runPromise(Effect.flip(read("FEATURES")));
  expect(error.message).not.toContain("sensitive");
});
