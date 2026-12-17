import { Option } from "effect";
import { describe, expect, it } from "vitest";
import { return_url, parse_return_to } from "../../../src/lib/auth/return-to.ts";

const origin = "https://artisan.st";
const origins = { site: origin, editor: "https://editor.artisan.st" };
const parse = parse_return_to(origin);

describe("return destination", () => {
  it("defaults to the account notice", () => {
    expect(return_url(origins, undefined)).toBe("https://artisan.st/auth/account");
    expect(return_url({ ...origins, site: "https://artisan.localhost" }, null)).toBe("https://artisan.localhost/auth/account");
  });

  it("sends retired paths to the account notice and preserves other site destinations", () => {
    expect(return_url(origins, "/dashboard?settings=sign-in")).toBe("https://artisan.st/auth/account");
    expect(return_url(origins, "/terms?lang=en")).toBe("https://artisan.st/terms?lang=en");
  });

  it("returns the browser Editor to where it started sign-in", () => {
    expect(return_url(origins, "https://editor.artisan.st/")).toBe("https://editor.artisan.st/");
    expect(return_url(origins, "https://editor.artisan.st/?machine=mch_01")).toBe("https://editor.artisan.st/?machine=mch_01");
  });

  it.each(["http://editor.artisan.st/", "https://editor.artisan.st.evil.invalid/", "https://editor.artisan.st//evil.invalid"])(
    "shows the account notice for a look-alike Editor destination: %s", (candidate) => {
      expect(return_url(origins, candidate)).toBe("https://artisan.st/auth/account");
    },
  );

  it.each(["//example.com", "https://example.com/dashboard", "/\\example.com", "javascript:alert(1)", "/dashboard/%2f", "/".repeat(513)])(
    "rejects an unsafe redirect: %s", (candidate) => {
      expect(parse(candidate)).toEqual(Option.none());
      expect(return_url(origins, candidate)).toBe("https://artisan.st/auth/account");
    },
  );
});
