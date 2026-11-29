import { describe, expect, it } from "vitest";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import {
  cookie_domain_for,
  CORE_PROD_ORIGIN,
  normalize_origin,
  parse_postgres_url,
  RELAY_PROD_ORIGIN,
  SITE_PROD_ORIGIN,
  validate_origins,
} from "../src/config.ts";

describe("cloud infra config", () => {
  it("accepts canonical prod origins and rejects non-prod reuse", () => {
    expect(() =>
      Effect.runSync(validate_origins("prod", SITE_PROD_ORIGIN, CORE_PROD_ORIGIN, RELAY_PROD_ORIGIN)),
    ).not.toThrow();

    expect(
      Effect.runSync(
        Effect.result(validate_origins("staging", SITE_PROD_ORIGIN, "https://api-staging.artisan.st", "https://relay-staging.artisan.st")),
      )._tag,
    ).toBe("Failure");
  });

  it("derives root cookie domain for artisan.st", () => {
    expect(cookie_domain_for("https://artisan.st")).toBe("artisan.st");
    expect(cookie_domain_for("https://staging.artisan.st")).toBe("artisan.st");
  });

  it("normalizes bare origins and rejects paths or credentials", () => {
    expect(Effect.runSync(normalize_origin("https://artisan.st/", "AST_SITE_ORIGIN"))).toBe("https://artisan.st");
    expect(Effect.runSync(Effect.result(normalize_origin("https://artisan.st/auth", "AST_SITE_ORIGIN")))._tag).toBe("Failure");
  });

  it("parses postgres origin URLs while redacting password", () => {
    const parsed = Effect.runSync(parse_postgres_url("postgres://core:s3cret@db.example.com:5432/artisan"));
    expect(parsed.host).toBe("db.example.com");
    expect(parsed.port).toBe(5432);
    expect(parsed.database).toBe("artisan");
    expect(Redacted.value(parsed.password)).toBe("s3cret");
  });
});
