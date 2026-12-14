import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { serve } from "../src/cdn.ts";

const request = (path: string) => new Request("https://cdn.artisan.st" + path);

describe("model referrals", () => {
  it("keeps the configuration on the reviewed branch and ignores query parameters", async () => {
    const response = await Effect.runPromise(
      serve(request("/refer/parakeet-ultra?url=https://example.org"), fetch),
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "https://raw.githubusercontent.com/artisanstreet/cloud/master/apps/editor/models/parakeet-ultra.json",
    );
  });

  it.each(["/refer/foo/bar", "/refer/..", "/download/%2f", "/refer/https:example.org"])(
    "rejects invalid paths %s",
    async (path) => {
      expect((await Effect.runPromise(serve(request(path), fetch))).status).toBe(404);
    },
  );

  it("can read a mirror on Workers without following a redirected configuration", async () => {
    const resolve = (config: Response) => Effect.runPromise(
      serve(request("/download/parakeet-ultra"), async (_, options) => {
        switch (options?.redirect) {
          case "error":
            throw new TypeError("Unsupported redirect mode on Workers");
          case "manual":
            return config;
          default:
            return Response.json({ url: "https://unreviewed.example/model" });
        }
      }),
    );
    const response = await resolve(Response.json({ url: "https://mirror.example/model" }));
    expect(response.headers.get("location")).toBe("https://mirror.example/model");
    const redirected = await resolve(Response.redirect("https://unreviewed.example/config"));
    expect(redirected.status).toBe(502);
    expect(redirected.headers.has("location")).toBe(false);
  });

  it("uses the current configured mirror and rejects insecure targets", async () => {
    const resolve = (url: string) =>
      Effect.runPromise(
        serve(request("/download/parakeet-ultra"), async () => Response.json({ url })),
      );
    expect((await resolve("https://example.org/model")).headers.get("location")).toBe(
      "https://example.org/model",
    );
    expect((await resolve("http://example.org/model")).status).toBe(502);
  });
});
