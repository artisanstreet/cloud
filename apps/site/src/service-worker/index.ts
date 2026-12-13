import { self } from "$app/service-worker";
import { immutable } from "$app/manifest";
import { version } from "$app/env";
import { Effect } from "effect";

const prefix = "artisan.passwords.shell.";
const bucket = prefix + version;
const home = "/passwords";
const files = new Set(
  immutable
    .map((file) => new URL(file.path, self.location.origin))
    .filter(
      (file) =>
        file.origin === self.location.origin && /\.(?:js|css|woff2|svg|ttf)$/.test(file.pathname),
    )
    .map((file) => file.pathname),
);
const open = Effect.tryPromise(() => self.caches.open(bucket));
const install = Effect.gen(function* () {
  const cache = yield* open;
  const resources = [home, "/passwords.webmanifest", "/passwords.svg", ...files];
  yield* Effect.tryPromise(() =>
    cache.addAll(
      resources.map(
        (path) =>
          new Request(new URL(path, self.location.origin), {
            credentials: "omit",
            redirect: "error",
            cache: "reload",
          }),
      ),
    ),
  );
});
const activate = Effect.gen(function* () {
  const keys = yield* Effect.tryPromise(() => self.caches.keys());
  yield* Effect.forEach(
    keys.filter((name) => name.startsWith(prefix) && name !== bucket),
    (name) => Effect.tryPromise(() => self.caches.delete(name)),
  );
  yield* Effect.tryPromise(() => self.clients.claim());
});
const cached = (file: string) =>
  Effect.gen(function* () {
    const cache = yield* open;
    const stored = yield* Effect.tryPromise(() => cache.match(file));
    return stored ?? (yield* Effect.fail(new Error("Missing Passwords shell")));
  });

self.addEventListener("install", (event) => event.waitUntil(Effect.runPromise(install)));
self.addEventListener("activate", (event) => event.waitUntil(Effect.runPromise(activate)));
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.search) return;
  const path = url.pathname;
  const network = Effect.tryPromise(() => self.fetch(request));
  if (path === home && request.mode === "navigate") {
    event.respondWith(Effect.runPromise(network.pipe(Effect.catch(() => cached(home)))));
    return;
  }
  if (files.has(path) || path === "/passwords.webmanifest" || path === "/passwords.svg")
    event.respondWith(Effect.runPromise(cached(path).pipe(Effect.catch(() => network))));
});
