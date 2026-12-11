import { Data, Effect, Match, Option } from "effect";
import { mirror, MirrorOutcome, type MirrorError, type Store } from "./mirror.ts";
import { route_of, served_headers, type Served } from "./route.ts";

export interface EditorEnv {
  readonly EDITOR_BUCKET: R2Bucket;
}

class BucketReadFailed extends Data.TaggedError("BucketReadFailed")<{
  readonly key: string;
  readonly cause: unknown;
}> {}

class EdgeCacheFailed extends Data.TaggedError("EdgeCacheFailed")<{
  readonly key: string;
  readonly cause: unknown;
}> {}

const not_found = () => new Response("not found", { status: 404, headers: { "cache-control": "no-store" } });

const body_of = (found: R2Object | R2ObjectBody): Option.Option<ReadableStream> =>
  "body" in found ? Option.some(found.body) : Option.none();

const response_of = (request: Request, route: Served, found: R2Object | R2ObjectBody): Response => {
  const headers = served_headers(route, found.httpEtag);
  return Option.match(body_of(found), {
    onNone: () => new Response(null, { status: 304, headers }),
    onSome: (body) =>
      Match.value(request.method).pipe(
        Match.when("HEAD", () => {
          void body.cancel();
          return new Response(null, { headers });
        }),
        Match.orElse(() => new Response(body, { headers })),
      ),
  });
};

const from_bucket = (request: Request, env: EditorEnv, route: Served) =>
  Effect.tryPromise({
    try: () => env.EDITOR_BUCKET.get(route.key, { onlyIf: request.headers }),
    catch: (cause) => new BucketReadFailed({ key: route.key, cause }),
  }).pipe(
    Effect.map((found) =>
      Option.match(Option.fromNullable(found), {
        onNone: not_found,
        onSome: (object) => response_of(request, route, object),
      }),
    ),
  );

const remember = (ctx: ExecutionContext, request: Request, route: Served, response: Response) =>
  Effect.sync(() =>
    Match.value(request.method === "GET" && response.status === 200).pipe(
      Match.when(true, () =>
        ctx.waitUntil(
          Effect.runPromise(
            Effect.tryPromise({
              try: () => caches.default.put(request.url, response.clone()),
              catch: (cause) => new EdgeCacheFailed({ key: route.key, cause }),
            }).pipe(Effect.catchAll(report)),
          ),
        ),
      ),
      Match.orElse(() => undefined),
    ),
  );

const from_edge = (request: Request, env: EditorEnv, ctx: ExecutionContext, route: Served) =>
  Effect.tryPromise({
    try: () => caches.default.match(request),
    catch: (cause) => new EdgeCacheFailed({ key: route.key, cause }),
  }).pipe(
    Effect.flatMap((hit) =>
      Option.match(Option.fromNullable(hit), {
        onSome: (response) => Effect.succeed(response),
        onNone: () =>
          from_bucket(request, env, route).pipe(
            Effect.tap((response) => remember(ctx, request, route, response)),
          ),
      }),
    ),
  );

const routed = (request: Request, env: EditorEnv, ctx: ExecutionContext) =>
  Match.value(route_of(new URL(request.url).pathname)).pipe(
    Match.tagsExhaustive({
      Missing: () => Effect.succeed(not_found()),
      Pointer: (route) => from_bucket(request, env, route),
      Build: (route) => from_edge(request, env, ctx, route),
    }),
  );

const report = (failure: BucketReadFailed | EdgeCacheFailed) =>
  Effect.sync(() => console.error(failure._tag, failure.key, String(failure.cause)));

const serve = (request: Request, env: EditorEnv, ctx: ExecutionContext) =>
  Match.value(request.method).pipe(
    Match.when("GET", () => routed(request, env, ctx)),
    Match.when("HEAD", () => routed(request, env, ctx)),
    Match.orElse(() =>
      Effect.succeed(new Response(null, { status: 405, headers: { allow: "GET, HEAD" } })),
    ),
  );

const store_of = (bucket: R2Bucket): Store => ({
  read_text: (key) => bucket.get(key).then((found) => (found === null ? null : found.text())),
  exists: (key) => bucket.head(key).then((found) => found !== null),
  write: (key, body, sha256) => bucket.put(key, body, sha256 === undefined ? {} : { sha256 }).then(() => undefined),
});

const github_fetch = (url: string) =>
  fetch(url, { headers: { "user-agent": "artisan-editor-host", accept: "application/octet-stream" } });

const report_mirror = (failure: MirrorError) =>
  Effect.sync(() => console.error("EditorMirrorFailed", failure._tag, JSON.stringify(failure)));

const log_outcome = (outcome: MirrorOutcome) =>
  Effect.sync(() =>
    MirrorOutcome.$match(outcome, {
      Unchanged: ({ channels }) => console.log("EditorMirrorUnchanged", JSON.stringify(channels)),
      Moved: ({ channels, served }) => console.log("EditorMirrorMoved", served, JSON.stringify(channels)),
      NothingPublished: () => console.log("EditorMirrorNothingPublished"),
    }),
  );

export default {
  scheduled: (_event, env, ctx) =>
    ctx.waitUntil(
      Effect.runPromise(
        mirror({ store: store_of(env.EDITOR_BUCKET), fetch: github_fetch }).pipe(
          Effect.flatMap(log_outcome),
          Effect.catchAll(report_mirror),
        ),
      ),
    ),
  fetch: (request, env, ctx) =>
    Effect.runPromise(
      serve(request, env, ctx).pipe(
        Effect.catchAll((failure) =>
          report(failure).pipe(
            Effect.as(new Response("unavailable", { status: 502, headers: { "cache-control": "no-store" } })),
          ),
        ),
      ),
    ),
} satisfies ExportedHandler<EditorEnv>;
