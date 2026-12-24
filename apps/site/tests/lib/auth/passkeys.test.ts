import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { creation_options } from "../../../src/lib/auth/passkeys.ts";

const options = {
  rp_id: "artisan.st",
  rp_name: "Artisan",
  challenge: "____-w",
  user: { id: "AAEC_w", name: "casey@example.test", display_name: "Casey" },
  exclude: ["AAE", "_w"],
  expires_at: "2026-12-21T05:20:00.000Z",
  request_id: "test",
};

describe("passkey enrollment", () => {
  it("passes the server’s binary challenge, user handle and excluded credentials through to the authenticator", async () => {
    const public_key = await Effect.runPromise(creation_options(options));
    expect(public_key.challenge).toEqual(Uint8Array.of(255, 255, 255, 251));
    expect(public_key.user.id).toEqual(Uint8Array.of(0, 1, 2, 255));
    expect(public_key.excludeCredentials.map((key) => key.id)).toEqual([
      Uint8Array.of(0, 1),
      Uint8Array.of(255),
    ]);
  });

  it("rejects malformed excluded credentials before showing a prompt", async () => {
    const result = await Effect.runPromise(
      Effect.flip(creation_options({ ...options, exclude: ["A"] })),
    );
    expect(result._tag).toBe("SchemaError");
  });
});
