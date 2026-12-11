import { Data, Effect, Match, Option, Schema } from "effect";
import {
  based_index,
  build_key,
  build_of,
  channel_pointer_url,
  Channels,
  release_asset_url,
  ReleasePointer,
  same_channels,
  served_build,
  stable_build_of,
  WEB_ASSET_PREFIX,
  WEB_MANIFEST,
  WebBuild,
  type Channel,
  type WebFile,
} from "./release.ts";

export interface Store {
  readonly read_text: (key: string) => Promise<string | null>;
  readonly exists: (key: string) => Promise<boolean>;
  readonly write: (key: string, body: ReadableStream | string, sha256?: string) => Promise<void>;
}

export type Fetch = (url: string) => Promise<Response>;

export interface MirrorDeps {
  readonly store: Store;
  readonly fetch: Fetch;
}

export class ReleaseFetchFailed extends Data.TaggedError("ReleaseFetchFailed")<{
  readonly url: string;
  readonly status: Option.Option<number>;
  readonly cause: unknown;
}> {}

export class ReleaseDocumentInvalid extends Data.TaggedError("ReleaseDocumentInvalid")<{
  readonly url: string;
  readonly cause: unknown;
}> {}

export class StoreFailed extends Data.TaggedError("StoreFailed")<{
  readonly step: "read" | "check" | "write";
  readonly key: string;
  readonly cause: unknown;
}> {}

export class StoredChannelsInvalid extends Data.TaggedError("StoredChannelsInvalid")<{
  readonly cause: unknown;
}> {}

export class IndexWithoutHead extends Data.TaggedError("IndexWithoutHead")<{
  readonly build: string;
}> {}

export class BuildFileMissing extends Data.TaggedError("BuildFileMissing")<{
  readonly build: string;
  readonly file: string;
}> {}

export type MirrorError =
  | ReleaseFetchFailed
  | ReleaseDocumentInvalid
  | StoreFailed
  | StoredChannelsInvalid
  | IndexWithoutHead
  | BuildFileMissing;

const no_channels: Channels = { stable: null, nightly: null };

const read_text = (deps: MirrorDeps, key: string) =>
  Effect.tryPromise({
    try: () => deps.store.read_text(key),
    catch: (cause) => new StoreFailed({ step: "read", key, cause }),
  }).pipe(Effect.map(Option.fromNullable));

const exists = (deps: MirrorDeps, key: string) =>
  Effect.tryPromise({
    try: () => deps.store.exists(key),
    catch: (cause) => new StoreFailed({ step: "check", key, cause }),
  });

const write = (deps: MirrorDeps, key: string, body: ReadableStream | string, sha256?: string) =>
  Effect.tryPromise({
    try: () => deps.store.write(key, body, sha256),
    catch: (cause) => new StoreFailed({ step: "write", key, cause }),
  });

const fetch_found = (deps: MirrorDeps, url: string) =>
  Effect.tryPromise({
    try: () => deps.fetch(url),
    catch: (cause) => new ReleaseFetchFailed({ url, status: Option.none(), cause }),
  }).pipe(
    Effect.flatMap((response) =>
      Match.value(response.status).pipe(
        Match.when(404, () => Effect.succeed(Option.none<Response>())),
        Match.when(
          (status) => response.ok && status === 200,
          () => Effect.succeed(Option.some(response)),
        ),
        Match.orElse((status) =>
          Effect.fail(new ReleaseFetchFailed({ url, status: Option.some(status), cause: response.statusText })),
        ),
      ),
    ),
  );

const fetch_document = <A, I>(deps: MirrorDeps, url: string, schema: Schema.Schema<A, I>) =>
  fetch_found(deps, url).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeed(Option.none<A>()),
        onSome: (response) =>
          Effect.tryPromise({
            try: () => response.text(),
            catch: (cause) => new ReleaseFetchFailed({ url, status: Option.some(response.status), cause }),
          }).pipe(
            Effect.flatMap((text) =>
              Schema.decodeUnknown(Schema.parseJson(schema))(text).pipe(
                Effect.mapError((cause) => new ReleaseDocumentInvalid({ url, cause })),
              ),
            ),
            Effect.map(Option.some),
          ),
      }),
    ),
  );

const released_build = (deps: MirrorDeps, channel: Channel) =>
  fetch_document(deps, channel_pointer_url(channel), ReleasePointer).pipe(
    Effect.map(
      Option.flatMap((pointer) =>
        Match.value(channel).pipe(
          Match.when("stable", () => stable_build_of(pointer.version)),
          Match.when("nightly", () => build_of(pointer.version)),
          Match.exhaustive,
        ),
      ),
    ),
  );

const fetch_build_file = (deps: MirrorDeps, build: string, file: WebFile) =>
  Effect.gen(function* () {
    const missing = new BuildFileMissing({ build, file: file.name });
    const response = yield* fetch_found(deps, release_asset_url(build, `${WEB_ASSET_PREFIX}${file.name}`));
    const body = yield* Option.flatMap(response, (found) => Option.fromNullable(found.body)).pipe(
      Effect.mapError(() => missing),
    );
    yield* write(deps, build_key(build, file.name), body, file.sha256);
  });

const mirror_file = (deps: MirrorDeps, build: string, file: WebFile) =>
  exists(deps, build_key(build, file.name)).pipe(
    Effect.flatMap((present) =>
      Match.value(present).pipe(
        Match.when(true, () => Effect.void),
        Match.when(false, () => fetch_build_file(deps, build, file)),
        Match.exhaustive,
      ),
    ),
  );

const mirrored_build = (deps: MirrorDeps, build: string) =>
  exists(deps, build_key(build, WEB_MANIFEST)).pipe(
    Effect.flatMap((present) =>
      Match.value(present).pipe(
        Match.when(true, () => Effect.succeed(Option.some(build))),
        Match.when(false, () =>
          fetch_document(deps, release_asset_url(build, WEB_MANIFEST), WebBuild).pipe(
            Effect.flatMap(
              Option.match({
                onNone: () => Effect.succeed(Option.none<string>()),
                onSome: (manifest) =>
                  Effect.forEach(manifest.files, (file) => mirror_file(deps, build, file), { discard: true }).pipe(
                    Effect.zipRight(write(deps, build_key(build, WEB_MANIFEST), JSON.stringify(manifest))),
                    Effect.as(Option.some(build)),
                  ),
              }),
            ),
          ),
        ),
        Match.exhaustive,
      ),
    ),
  );

const channel_build = (deps: MirrorDeps, channel: Channel, current: Channels) =>
  released_build(deps, channel).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeed(Option.none<string>()),
        onSome: (build) => mirrored_build(deps, build),
      }),
    ),
    Effect.map((build) => Option.getOrElse(build, () => current[channel])),
  );

const stored_channels = (deps: MirrorDeps) =>
  read_text(deps, "channels.json").pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeed(Option.none<Channels>()),
        onSome: (text) =>
          Schema.decodeUnknown(Schema.parseJson(Channels))(text).pipe(
            Effect.mapError((cause) => new StoredChannelsInvalid({ cause })),
            Effect.map(Option.some),
          ),
      }),
    ),
  );

const required_text = (deps: MirrorDeps, build: string, file: string) =>
  read_text(deps, build_key(build, file)).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.fail(new BuildFileMissing({ build, file })),
        onSome: Effect.succeed,
      }),
    ),
  );

const point_at = (deps: MirrorDeps, build: string, channels: Channels) =>
  Effect.gen(function* () {
    const index = yield* required_text(deps, build, "index.html");
    const based = yield* Option.match(based_index(index, build), {
      onNone: () => Effect.fail(new IndexWithoutHead({ build })),
      onSome: Effect.succeed,
    });
    const worker = yield* required_text(deps, build, "sw.js");
    yield* write(deps, "index.html", based);
    yield* write(deps, "sw.js", worker);
    yield* write(deps, "channels.json", JSON.stringify(channels));
  });

export type MirrorOutcome = Data.TaggedEnum<{
  Unchanged: { readonly channels: Channels };
  Moved: { readonly channels: Channels; readonly served: string };
  NothingPublished: {};
}>;

export const MirrorOutcome = Data.taggedEnum<MirrorOutcome>();

export const mirror = (deps: MirrorDeps) =>
  Effect.gen(function* () {
    const stored = yield* stored_channels(deps);
    const current = Option.getOrElse(stored, () => no_channels);
    const next: Channels = {
      stable: yield* channel_build(deps, "stable", current),
      nightly: yield* channel_build(deps, "nightly", current),
    };
    const unchanged = Option.isSome(stored) && same_channels(current, next);
    return yield* Option.match(served_build(next), {
      onNone: () => Effect.succeed(MirrorOutcome.NothingPublished()),
      onSome: (served) =>
        Match.value(unchanged).pipe(
          Match.when(true, () => Effect.succeed(MirrorOutcome.Unchanged({ channels: next }))),
          Match.when(false, () =>
            point_at(deps, served, next).pipe(Effect.as(MirrorOutcome.Moved({ channels: next, served }))),
          ),
          Match.exhaustive,
        ),
    });
  });
