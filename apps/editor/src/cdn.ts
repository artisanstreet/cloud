import { Data, Effect, Match, Schema } from "effect";

const root = "https://raw.githubusercontent.com/artisanstreet/cloud/master/apps/editor/models";
const model = /^\/(refer|download)\/([a-z0-9][a-z0-9.-]{0,79})$/;

class ConfigUnavailable extends Data.TaggedError("ConfigUnavailable")<{
  readonly cause: unknown;
}> {}

const target = Schema.Struct({
  url: Schema.String.pipe(Schema.pattern(/^https:\/\/[a-z0-9.-]+\/[^\s\\]+$/)),
});

const redirect = (url: string) =>
  new Response(null, { status: 302, headers: { location: url, "cache-control": "no-store" } });

const unavailable = (status: number) =>
  new Response(null, { status, headers: { "cache-control": "no-store" } });

const download = (config: string, load: typeof fetch) =>
  Effect.tryPromise({
    try: () => load(config, { redirect: "manual" }),
    catch: (cause) => new ConfigUnavailable({ cause }),
  }).pipe(
    Effect.flatMap((response) =>
      Match.value(response.status).pipe(
        Match.when(200, () =>
          Effect.tryPromise({
            try: () => response.json(),
            catch: (cause) => new ConfigUnavailable({ cause }),
          }).pipe(
            Effect.flatMap(Schema.decodeUnknown(target)),
            Effect.map(({ url }) => redirect(url)),
          ),
        ),
        Match.when(404, () => Effect.succeed(unavailable(404))),
        Match.orElse(() => Effect.succeed(unavailable(502))),
      ),
    ),
    Effect.catchAll(() => Effect.succeed(unavailable(502))),
  );

export const serve = (request: Request, load: typeof fetch) =>
  Match.value(request.method).pipe(
    Match.whenOr("GET", "HEAD", () =>
      Match.value(model.exec(new URL(request.url).pathname)).pipe(
        Match.when(null, () => Effect.succeed(unavailable(404))),
        Match.orElse(([, action, slug]) => {
          const config = `${root}/${slug}.json`;
          return action === "refer" ? Effect.succeed(redirect(config)) : download(config, load);
        }),
      ),
    ),
    Match.orElse(() =>
      Effect.succeed(new Response(null, { status: 405, headers: { allow: "GET, HEAD" } })),
    ),
  );

export default {
  fetch: (request) => Effect.runPromise(serve(request, fetch)),
} satisfies ExportedHandler;
