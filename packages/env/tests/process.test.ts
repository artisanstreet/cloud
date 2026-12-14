import { Effect } from "effect";
import { expect, it } from "vitest";
import { Secret } from "@artisanstreet/passwords";
import { environment } from "../src/process.ts";

const variable = (variable: string, value: string, format: "string" | "json") =>
  Secret.make({ project: "Sample", environment: "Dev", variable, value, format });

it("passes only approved values and format hints while stripping binding material", async () => {
  const child = await Effect.runPromise(
    environment(
      { ARTISAN_PASSWORDS_TOKEN: "must be removed", ARTISAN_ENV_JSON: "stale", USER: "alex" },
      [variable("PASSWORD", "1234", "string"), variable("APP", '{"limit":40}', "json")],
    ),
  );
  expect(child).toEqual({
    USER: "alex",
    PASSWORD: "1234",
    APP: '{"limit":40}',
    ARTISAN_ENV_JSON: '["APP"]',
  });
});
it("rejects process control variables even when the sender supplied them", async () => {
  for (const name of ["NODE_OPTIONS", "ld_preload", "BASH_ENV", "ARTISAN_PASSWORDS_TOKEN"]) {
    const result = await Effect.runPromise(
      Effect.flip(environment({}, [variable(name, "untrusted", "string")])),
    );
    expect(result._tag).toBe("Denied");
  }
});
