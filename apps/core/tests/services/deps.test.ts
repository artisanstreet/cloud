import { describe, expect, it } from "vitest";
import { config_from_env, parse_cookie_domain } from "../../src/services/deps.ts";

const MASTER_KEY = "QkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkI";

describe("parse_cookie_domain", () => {
  const sites = ["https://auth.artisan.st", "https://dashboard.artisan.st"];

  it("accepts a parent domain of both browser sites, with or without a leading dot", () => {
    expect(parse_cookie_domain("artisan.st", sites)).toBe("artisan.st");
    expect(parse_cookie_domain(".Artisan.st", sites)).toBe("artisan.st");
    expect(parse_cookie_domain(null, sites)).toBeNull();
  });

  it("refuses a domain the browser would not send to one of the sites", () => {
    expect(() => parse_cookie_domain("auth.artisan.st", sites)).toThrow(/does not cover dashboard\.artisan\.st/);
    expect(() => parse_cookie_domain("rtisan.st", sites)).toThrow(/does not cover/);
  });

  it("refuses anything that is not a bare domain", () => {
    expect(() => parse_cookie_domain("https://artisan.st", sites)).toThrow(/bare domain/);
    expect(() => parse_cookie_domain("localhost", sites)).toThrow(/bare domain/);
  });
});

describe("passkey relying party", () => {
  const relying_party = (env: Record<string, string>) =>
    config_from_env({ CORE_ENV: "test", CORE_MASTER_KEY: MASTER_KEY, ...env }).relying_party;

  it("follows the public site, and falls back to localhost when the site has no domain", () => {
    expect(
      relying_party({ SITE_PUBLIC_BASE_URL: "https://artisan.st", AUTH_PUBLIC_BASE_URL: "https://auth.artisan.st" }),
    ).toEqual({ id: "artisan.st", origins: ["https://artisan.st"] });
    expect(
      relying_party({
        CORE_ENV: "production",
        CORE_PUBLIC_BASE_URL: "https://api.artisan.st",
        RELAY_INTERNAL_TOKEN: "relay-secret",
        MAIL_PROVIDER: "cloudflare",
      }),
    ).toEqual({ id: "artisan.st", origins: ["https://artisan.st"] });
    expect(relying_party({})).toEqual({ id: "localhost", origins: ["https://localhost"] });
    expect(relying_party({ SITE_PUBLIC_BASE_URL: "http://127.0.0.1:5101" }).id).toBe("localhost");
  });

  it("accepts the hosted Editor beside the site without listing origins by hand", () => {
    expect(
      relying_party({ SITE_PUBLIC_BASE_URL: "https://artisan.st", EDITOR_PUBLIC_BASE_URL: "https://editor.artisan.st" }),
    ).toEqual({ id: "artisan.st", origins: ["https://artisan.st", "https://editor.artisan.st"] });
    expect(
      relying_party({ SITE_PUBLIC_BASE_URL: "http://localhost:5101", EDITOR_PUBLIC_BASE_URL: "http://localhost:5102" }),
    ).toEqual({ id: "localhost", origins: ["https://localhost", "http://localhost:5101", "http://localhost:5102"] });
  });

  it("leaves out an Editor the relying party does not cover, and lets a listed set replace the default", () => {
    expect(
      relying_party({ SITE_PUBLIC_BASE_URL: "https://artisan.st", EDITOR_PUBLIC_BASE_URL: "https://editor.example.com" }),
    ).toEqual({ id: "artisan.st", origins: ["https://artisan.st"] });
    expect(
      relying_party({
        SITE_PUBLIC_BASE_URL: "https://artisan.st",
        EDITOR_PUBLIC_BASE_URL: "https://editor.artisan.st",
        CORE_PASSKEY_ORIGINS: "https://artisan.st",
      }),
    ).toEqual({ id: "artisan.st", origins: ["https://artisan.st"] });
  });

  it("refuses origins a browser would not allow to use the relying party", () => {
    expect(() =>
      relying_party({ CORE_PASSKEY_RP_ID: "artisan.st", CORE_PASSKEY_ORIGINS: "https://artisan.st,https://notartisan.st" }),
    ).toThrow(/does not cover https:\/\/notartisan\.st/);
    expect(() => relying_party({ CORE_PASSKEY_RP_ID: "https://artisan.st" })).toThrow(/bare domain/);
  });
});

describe("config_from_env", () => {
  const prod_base = {
    CORE_ENV: "production",
    CORE_PUBLIC_BASE_URL: "https://api.artisan.st",
    CORE_MASTER_KEY: MASTER_KEY,
    MAIL_PROVIDER: "cloudflare",
  };

  it("refuses unset, empty, or whitespace-only RELAY_INTERNAL_TOKEN in production", () => {
    expect(() => config_from_env(prod_base)).toThrow(/RELAY_INTERNAL_TOKEN/);
    expect(() => config_from_env({ ...prod_base, RELAY_INTERNAL_TOKEN: "" })).toThrow(/RELAY_INTERNAL_TOKEN/);
    expect(() => config_from_env({ ...prod_base, RELAY_INTERNAL_TOKEN: "   \t\n " })).toThrow(/RELAY_INTERNAL_TOKEN/);
  });

  it("accepts and trims a non-empty RELAY_INTERNAL_TOKEN in production", () => {
    const cfg = config_from_env({ ...prod_base, RELAY_INTERNAL_TOKEN: "  prod-relay-secret  " });
    expect(cfg.relay_internal_token).toBe("prod-relay-secret");
  });
});
