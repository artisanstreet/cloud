import { Data, Match, Option } from "effect";

export type Route = Data.TaggedEnum<{
  Pointer: { readonly key: string };
  Build: { readonly key: string };
  Core: { readonly path: string; readonly methods: ReadonlyArray<string> };
  Missing: {};
}>;

export const Route = Data.taggedEnum<Route>();

export type Served = Extract<Route, { readonly key: string }>;

const pointers: ReadonlyMap<string, string> = new Map([
  ["/", "index.html"],
  ["/sw.js", "sw.js"],
  ["/channels.json", "channels.json"],
]);

const core_paths: ReadonlyMap<string, { readonly path: string; readonly methods: ReadonlyArray<string> }> = new Map([
  ["/mcp", { path: "/v1/mcp", methods: ["POST"] }],
  ["/.well-known/oauth-protected-resource", { path: "/v1/mcp/resource", methods: ["GET"] }],
  ["/.well-known/oauth-protected-resource/mcp", { path: "/v1/mcp/resource", methods: ["GET"] }],
]);

const build_path = /^\/b\/([0-9A-Za-z][0-9A-Za-z.+-]{0,63})\/([0-9A-Za-z_-][0-9A-Za-z._-]{0,127})$/;

export const route_of = (pathname: string): Route =>
  Option.fromNullable(pointers.get(pathname)).pipe(
    Option.map((key) => Route.Pointer({ key })),
    Option.orElse(() => Option.fromNullable(core_paths.get(pathname)).pipe(Option.map(Route.Core))),
    Option.orElse(() =>
      Option.fromNullable(build_path.exec(pathname)).pipe(
        Option.map(([, version, file]) => Route.Build({ key: `b/${version}/${file}` })),
      ),
    ),
    Option.getOrElse(() => Route.Missing()),
  );

const content_types: ReadonlyMap<string, string> = new Map([
  ["html", "text/html; charset=utf-8"],
  ["js", "text/javascript; charset=utf-8"],
  ["json", "application/json"],
  ["wasm", "application/wasm"],
  ["ttf", "font/ttf"],
  ["woff2", "font/woff2"],
  ["ico", "image/x-icon"],
  ["svg", "image/svg+xml"],
  ["png", "image/png"],
]);

const content_type_of = (key: string): string =>
  Option.fromNullable(key.split(".").at(-1)).pipe(
    Option.flatMap((extension) => Option.fromNullable(content_types.get(extension))),
    Option.getOrElse(() => "application/octet-stream"),
  );

const cache_control_of = (route: Served): string =>
  Match.value(route).pipe(
    Match.tagsExhaustive({
      Pointer: () => "no-cache",
      Build: () => "public, max-age=31536000, immutable",
    }),
  );

export const served_headers = (route: Served, etag: string): Headers =>
  new Headers({
    "content-type": content_type_of(route.key),
    "cache-control": cache_control_of(route),
    etag,
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cross-origin-opener-policy": "same-origin",
  });
