import { Option, Schema } from "effect";

export const EDITOR_RELEASES = "https://github.com/artisanstreet/editor/releases";

export const WEB_MANIFEST = "editor-web.json";

export const WEB_ASSET_PREFIX = "editor-web-";

const file_name = /^[0-9A-Za-z_-][0-9A-Za-z._-]{0,127}$/;

const build_name = /^[0-9A-Za-z][0-9A-Za-z.-]{0,63}$/;

const stable_version = /^\d+\.\d+\.\d+$/;

export const WebFile = Schema.Struct({
  name: Schema.String.pipe(Schema.pattern(file_name)),
  sha256: Schema.String.pipe(Schema.pattern(/^[0-9a-f]{64}$/)),
});

export type WebFile = typeof WebFile.Type;

const has_shell = (files: ReadonlyArray<WebFile>) =>
  ["index.html", "sw.js"].every((required) => files.some((file) => file.name === required));

export const WebBuild = Schema.Struct({
  version: Schema.String,
  files: Schema.Array(WebFile).pipe(
    Schema.filter(has_shell, { message: () => "a web build carries index.html and sw.js" }),
  ),
});

export type WebBuild = typeof WebBuild.Type;

export const ReleasePointer = Schema.Struct({ version: Schema.String });

export const Channels = Schema.Struct({
  stable: Schema.NullOr(Schema.String.pipe(Schema.pattern(build_name))),
  nightly: Schema.NullOr(Schema.String.pipe(Schema.pattern(build_name))),
});

export type Channels = typeof Channels.Type;

export type Channel = keyof Channels;

export const build_of = (version: string): Option.Option<string> =>
  Option.fromNullable(version.split("+", 1)[0]).pipe(Option.filter((build) => build_name.test(build)));

export const stable_build_of = (version: string): Option.Option<string> =>
  build_of(version).pipe(Option.filter((build) => stable_version.test(build)));

export const served_build = (channels: Channels): Option.Option<string> =>
  Option.fromNullable(channels.stable).pipe(Option.orElse(() => Option.fromNullable(channels.nightly)));

export const build_key = (build: string, file: string) => `b/${build}/${file}`;

export const release_asset_url = (build: string, asset: string) => `${EDITOR_RELEASES}/download/v${build}/${asset}`;

export const channel_pointer_url = (channel: Channel) =>
  channel === "nightly"
    ? `${EDITOR_RELEASES}/download/nightly/release.json`
    : `${EDITOR_RELEASES}/latest/download/release.json`;

export const based_index = (index: string, build: string): Option.Option<string> =>
  Option.fromNullable(/<head(\s[^>]*)?>/i.exec(index)).pipe(
    Option.map((head) => {
      const at = head.index + head[0].length;
      return `${index.slice(0, at)}<base href="/b/${build}/">${index.slice(at)}`;
    }),
  );

export const same_channels = (left: Channels, right: Channels) =>
  left.stable === right.stable && left.nightly === right.nightly;
