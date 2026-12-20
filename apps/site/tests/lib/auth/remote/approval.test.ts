import { Effect, Option } from "effect";
import { describe, expect, it } from "vitest";
import { confirmation_code, remote_request_of, sign_in_url } from "../../../../src/lib/auth/remote/approval.ts";

const challenge = "8O9v0tH5c0n3Yq1mW2xZ4bA6dE7fG8hJ9kL0pQ1rS2t";

const url = (query: Record<string, string>) => new URL(`https://artisan.st/auth/device?${new URLSearchParams(query)}`);

describe("a sign-in link opened from another device", () => {
  it("reads the challenge and the device's name", () => {
    expect(remote_request_of(url({ challenge, name: "  mini  " }))).toEqual(
      Option.some({ challenge, name: Option.some("mini") }),
    );
  });

  it("approves without a name when it is missing, empty, too long or only control characters", () => {
    const nameless = Option.some({ challenge, name: Option.none() });
    expect(remote_request_of(url({ challenge }))).toEqual(nameless);
    expect(remote_request_of(url({ challenge, name: "   " }))).toEqual(nameless);
    expect(remote_request_of(url({ challenge, name: "x".repeat(65) }))).toEqual(nameless);
    expect(remote_request_of(url({ challenge, name: "\u0007\u001b" }))).toEqual(nameless);
  });

  it("strips control characters a link could smuggle into the page", () => {
    expect(remote_request_of(url({ challenge, name: "mi\u001b[31mni\n" }))).toEqual(
      Option.some({ challenge, name: Option.some("mi[31mni") }),
    );
  });

  it("refuses a link whose challenge is missing or malformed", () => {
    expect(remote_request_of(url({ name: "mini" }))).toEqual(Option.none());
    expect(remote_request_of(url({ challenge: challenge.slice(1) }))).toEqual(Option.none());
    expect(remote_request_of(url({ challenge: `${challenge.slice(1)}+` }))).toEqual(Option.none());
  });

  it("shows the same six digits the device derives from its challenge", async () => {
    expect(await Effect.runPromise(confirmation_code(challenge))).toBe("208 199");
    expect(await Effect.runPromise(confirmation_code("A".repeat(43)))).toBe("687 813");
  });

  it("comes back to the same link after signing in", () => {
    const back = new URL(sign_in_url(`/auth/device?challenge=${challenge}&name=mini`), "https://artisan.st");
    expect(back.pathname).toBe("/auth");
    expect(back.searchParams.get("return_to")).toBe(`/auth/device?challenge=${challenge}&name=mini`);
  });
});
