import { Effect } from "effect";
import { expect, it } from "vitest";
import { api } from "../src/api.ts";

it("retries interrupted reads and pending checks without repeating rate limits or decisions", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const requests: string[] = [];
      const remote = api("https://example.org", async (url) => {
        const path = new URL(url).pathname.split("/").at(-1)!;
        requests.push(path);
        if (path === "waiting" && requests.length === 2) return Response.json([]);
        if (path === "poll" && requests.length === 6)
          return Response.json({ response: null, revoked: false });
        return new Response(null, { status: path === "status" ? 429 : 502 });
      });
      const link = {
        device: crypto.randomUUID(),
        credential: "example",
        email: "reader@example.org",
      };
      expect(yield* remote.waiting(link, "mailbox")).toEqual([]);
      expect(yield* Effect.flip(remote.status(link))).toHaveProperty("_tag", "Unavailable");
      yield* Effect.flip(remote.decide(link, "reference", null));
      expect((yield* remote.poll("reference", "proof")).response).toBeNull();
      expect(requests).toEqual(["waiting", "waiting", "status", "decide", "poll", "poll"]);
    }),
  ));
