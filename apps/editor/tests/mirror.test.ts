import { Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";
import { mirror, MirrorOutcome, type MirrorDeps } from "../src/mirror.ts";

const releases = "https://github.com/artisanstreet/editor/releases";
const nightly_pointer = `${releases}/download/nightly/release.json`;
const latest_pointer = `${releases}/latest/download/release.json`;

const index_html = `<!doctype html><html><head><meta charset="utf-8"><script type="module">import init from "./editor_aqua.js";</script></head></html>`;

const sha = (fill: string) => fill.repeat(64);

const web_release = (build: string, version: string) => ({
  [`${releases}/download/v${build}/editor-web.json`]: JSON.stringify({
    version,
    files: [
      { name: "index.html", sha256: sha("a") },
      { name: "sw.js", sha256: sha("b") },
      { name: "editor_aqua_bg.wasm", sha256: sha("c") },
    ],
  }),
  [`${releases}/download/v${build}/editor-web-index.html`]: index_html,
  [`${releases}/download/v${build}/editor-web-sw.js`]: `self.build = "${build}";`,
  [`${releases}/download/v${build}/editor-web-editor_aqua_bg.wasm`]: "wasm",
});

const world = (published: Record<string, string>, stored: Record<string, string> = {}) => {
  const objects = new Map(Object.entries(stored));
  const fetched: Array<string> = [];
  const deps: MirrorDeps = {
    store: {
      read_text: async (key) => objects.get(key) ?? null,
      exists: async (key) => objects.has(key),
      write: async (key, body) => {
        objects.set(key, typeof body === "string" ? body : await new Response(body).text());
      },
    },
    fetch: async (url) => {
      fetched.push(url);
      const body = published[url];
      return body === undefined ? new Response("missing", { status: 404 }) : new Response(body);
    },
  };
  return { deps, objects, fetched };
};

const run = (deps: MirrorDeps) => Effect.runPromise(mirror(deps));

describe("editor build mirror", () => {
  it("copies the newest nightly web build into the bucket and serves it from the root", async () => {
    const version = "0.0.0-nightly.20261211000000+abc";
    const build = "0.0.0-nightly.20261211000000";
    const { deps, objects } = world({
      [nightly_pointer]: JSON.stringify({ version }),
      [latest_pointer]: JSON.stringify({ version }),
      ...web_release(build, version),
    });

    const outcome = await run(deps);

    expect(outcome).toEqual(MirrorOutcome.Moved({ channels: { stable: null, nightly: build }, served: build }));
    expect(objects.get(`b/${build}/editor_aqua_bg.wasm`)).toBe("wasm");
    expect(objects.get("index.html")).toContain(`<head><base href="/b/${build}/"><meta charset="utf-8">`);
    expect(objects.get("sw.js")).toBe(`self.build = "${build}";`);
    expect(JSON.parse(objects.get("channels.json") ?? "")).toEqual({ stable: null, nightly: build });
  });

  it("keeps serving the previous build while a newer nightly has no web build yet", async () => {
    const old_build = "0.0.0-nightly.20261210000000";
    const { deps, objects } = world(
      {
        [nightly_pointer]: JSON.stringify({ version: "0.0.0-nightly.20261211000000+def" }),
        [latest_pointer]: JSON.stringify({ version: "0.0.0-nightly.20261211000000+def" }),
      },
      {
        "channels.json": JSON.stringify({ stable: null, nightly: old_build }),
        "index.html": "previous",
        [`b/${old_build}/editor-web.json`]: "{}",
      },
    );

    const outcome = await run(deps);

    expect(outcome).toEqual(MirrorOutcome.Unchanged({ channels: { stable: null, nightly: old_build } }));
    expect(objects.get("index.html")).toBe("previous");
  });

  it("prefers a stable release over the nightly at the root", async () => {
    const nightly = "0.0.0-nightly.20261211000000";
    const { deps, objects } = world({
      [nightly_pointer]: JSON.stringify({ version: `${nightly}+abc` }),
      [latest_pointer]: JSON.stringify({ version: "1.2.0" }),
      ...web_release(nightly, `${nightly}+abc`),
      ...web_release("1.2.0", "1.2.0"),
    });

    const outcome = await run(deps);

    expect(outcome).toEqual(MirrorOutcome.Moved({ channels: { stable: "1.2.0", nightly }, served: "1.2.0" }));
    expect(objects.get("index.html")).toContain(`<base href="/b/1.2.0/">`);
  });

  it("downloads nothing again once a build is mirrored", async () => {
    const version = "0.0.0-nightly.20261211000000+abc";
    const build = "0.0.0-nightly.20261211000000";
    const published = {
      [nightly_pointer]: JSON.stringify({ version }),
      [latest_pointer]: JSON.stringify({ version }),
      ...web_release(build, version),
    };
    const first = world(published);
    await run(first.deps);
    const second = world(published, Object.fromEntries(first.objects));

    const outcome = await run(second.deps);

    expect(outcome).toEqual(MirrorOutcome.Unchanged({ channels: { stable: null, nightly: build } }));
    expect(second.fetched).toEqual([latest_pointer, nightly_pointer]);
  });

  it("publishes nothing when no release carries a web build", async () => {
    const { deps, objects } = world({
      [nightly_pointer]: JSON.stringify({ version: "0.0.0-nightly.20261211000000+abc" }),
    });

    expect(await run(deps)).toEqual(MirrorOutcome.NothingPublished());
    expect(objects.size).toBe(0);
  });

  it("fails without moving the root when a listed build file is missing from the release", async () => {
    const version = "0.0.0-nightly.20261211000000+abc";
    const build = "0.0.0-nightly.20261211000000";
    const { [`${releases}/download/v${build}/editor-web-editor_aqua_bg.wasm`]: _wasm, ...incomplete } = web_release(
      build,
      version,
    );
    const { deps, objects } = world({ [nightly_pointer]: JSON.stringify({ version }), ...incomplete });

    const exit = await Effect.runPromiseExit(mirror(deps));

    expect(Exit.isFailure(exit)).toBe(true);
    expect(objects.has("index.html")).toBe(false);
    expect(objects.has(`b/${build}/editor-web.json`)).toBe(false);
  });
});
