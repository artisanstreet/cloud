import { describe, expect, it } from "vitest";
import { Route, route_of, served_headers } from "../src/route.ts";

describe("editor host routes", () => {
  it("maps the bootstrap files to their pointer objects", () => {
    expect(route_of("/")).toEqual(Route.Pointer({ key: "index.html" }));
    expect(route_of("/sw.js")).toEqual(Route.Pointer({ key: "sw.js" }));
    expect(route_of("/channels.json")).toEqual(Route.Pointer({ key: "channels.json" }));
  });

  it("maps versioned build files, nightly versions included", () => {
    expect(route_of("/b/0.9.0/editor_aqua_bg.wasm")).toEqual(Route.Build({ key: "b/0.9.0/editor_aqua_bg.wasm" }));
    expect(route_of("/b/0.9.1-nightly.20261209/editor_aqua.js")).toEqual(
      Route.Build({ key: "b/0.9.1-nightly.20261209/editor_aqua.js" }),
    );
  });

  it.each([
    "/index.html",
    "/b/0.9.0",
    "/b/0.9.0/",
    "/b/0.9.0/nested/editor_aqua.js",
    "/b/../channels.json",
    "/b/0.9.0/..",
    "/b/0.9.0/.env",
    "/b/%2e%2e/editor_aqua.js",
    "/sw.js/",
  ])("serves nothing for %s", (pathname) => {
    expect(route_of(pathname)).toEqual(Route.Missing());
  });

  it("caches builds forever and makes the bootstrap revalidate", () => {
    const wasm = served_headers(Route.Build({ key: "b/0.9.0/editor_aqua_bg.wasm" }), '"abc"');
    expect(wasm.get("content-type")).toBe("application/wasm");
    expect(wasm.get("cache-control")).toBe("public, max-age=31536000, immutable");

    const shell = served_headers(Route.Pointer({ key: "index.html" }), '"def"');
    expect(shell.get("content-type")).toBe("text/html; charset=utf-8");
    expect(shell.get("cache-control")).toBe("no-cache");
    expect(shell.get("etag")).toBe('"def"');
  });
});

describe("the MCP address", () => {
  it("passes the endpoint and its discovery documents to Core and nothing near them", () => {
    expect(route_of("/mcp")).toEqual(Route.Core({ path: "/v1/mcp", methods: ["POST"] }));
    const discovery = Route.Core({ path: "/v1/mcp/resource", methods: ["GET"] });
    expect(route_of("/.well-known/oauth-protected-resource")).toEqual(discovery);
    expect(route_of("/.well-known/oauth-protected-resource/mcp")).toEqual(discovery);
    expect(route_of("/mcp/")).toEqual(Route.Missing());
    expect(route_of("/v1/mcp")).toEqual(Route.Missing());
  });
});
