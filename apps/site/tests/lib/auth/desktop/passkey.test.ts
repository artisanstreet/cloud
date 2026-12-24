import { Effect, Option, Schema } from "effect";
import { describe, it, expect } from "vitest";
import { Answer, answer_url, Request, request_of } from "../../../../src/lib/auth/desktop/passkey.ts";

const state = "x".repeat(43);
const fields = { state, port: 40123, challenge: "y".repeat(43), rp_id: "artisan.st" as const };
const encode = Schema.encodeSync(Schema.StringFromBase64Url);
const hash = (value: unknown) => "#" + encode(JSON.stringify(value));
const task = Request.cases.Sign.make(fields);

describe("Editor passkey prompts", () => {
  it("keeps the account handle and the complete exclusion list for a registration", () => {
    const create = Request.cases.Create.make({
      ...fields,
      user: { id: "a".repeat(43), name: "casey@example.test", display_name: "Casey ᛗ" },
      exclude: ["AAE", "_w"],
    });
    expect(request_of(hash(create))).toEqual(Option.some(create));
  });

  it("rejects malformed challenges, state, other relying parties and non-local callback ports", () => {
    for (const change of [
      { port: -1 }, { port: 80 }, { port: 65536 }, { port: 1024.1 },
      { port: "10101@remote.invalid" }, { rp_id: "other.example" }, { state: "abc" }, { challenge: "" },
    ]) expect(request_of(hash({ ...task, ...change }))).toEqual(Option.none());
    expect(request_of("#not-json")).toEqual(Option.none());
  });

  it("only sends replies to the requesting loopback port and never puts credentials in a query", async () => {
    const parsed = Option.getOrThrow(request_of(hash({ ...task, redirect: "https://elsewhere.example" })));
    const reply = Answer.cases.Signed.make({
      state,
      credential: { id: "YQ", client_data_json: "Yg", authenticator_data: "Yw", signature: "ZA", user_handle: "ZQ" },
    });
    const url = new URL(await Effect.runPromise(answer_url(parsed.port, reply)));
    expect([url.origin, url.pathname, url.search]).toEqual(["http://127.0.0.1:40123", "/passkey/return", ""]);
    expect(Schema.decodeSync(Schema.StringFromBase64Url)(url.hash.slice(1))).toBe(JSON.stringify(reply));
  });
});
