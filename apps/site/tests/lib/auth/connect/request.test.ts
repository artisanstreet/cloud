import { Option } from "effect";
import { describe, expect, it } from "vitest";
import { app_request_of } from "../../../../src/lib/auth/connect/request.ts";

const asked = {
  response_type: "code",
  client_id: "app_01HZY3K8M9N0PQRSTVWXYZ0123",
  redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect",
  code_challenge: "8O9v0tH5c0n3Yq1mW2xZ4bA6dE7fG8hJ9kL0pQ1rS2t",
  code_challenge_method: "S256",
};

const url = (query: Record<string, string>) => new URL(`https://artisan.st/auth/connect?${new URLSearchParams(query)}`);

describe("an app's link to connect", () => {
  it("keeps what the app needs back and drops what Artisan doesn't use", () => {
    expect(app_request_of(url({ ...asked, state: "a b&c", scope: "editor" }))).toEqual(
      Option.some({ ...asked, state: "a b&c" }),
    );
  });

  it("refuses a link without a usable S256 challenge", () => {
    expect(app_request_of(url({ ...asked, code_challenge_method: "plain" }))).toEqual(Option.none());
    expect(app_request_of(url({ ...asked, code_challenge: "short" }))).toEqual(Option.none());
  });
});
