import { Data, Effect, Match, Option, Schema } from "effect";
import { AppRequest, CoreApi, type CoreFailure } from "@artisanstreet/core-client";
import { friendly_error } from "../sign-in/messages.ts";

interface Query {
  readonly searchParams: { readonly get: (name: string) => string | null };
}

const fields = [
  "response_type",
  "client_id",
  "redirect_uri",
  "code_challenge",
  "code_challenge_method",
  "resource",
  "state",
] as const;

const decode_request = Schema.decodeUnknownOption(AppRequest);
const decode_kept = Schema.decodeUnknownOption(Schema.fromJsonString(AppRequest));

export const app_request_of = (url: Query): Option.Option<AppRequest> =>
  decode_request(
    Object.fromEntries(
      fields.flatMap((name) =>
        Option.toArray(Option.map(Option.fromNullishOr(url.searchParams.get(name)), (value) => [name, value] as const)),
      ),
    ),
  );

class RequestLost extends Data.TaggedError("RequestLost") {}

const key = "artisan.auth.connect";

const keep = (request: AppRequest) =>
  Effect.try({ try: () => sessionStorage.setItem(key, JSON.stringify(request)), catch: () => new RequestLost() });

const recall: Effect.Effect<Option.Option<AppRequest>> = Effect.try({
  try: () => sessionStorage.getItem(key),
  catch: () => new RequestLost(),
}).pipe(
  Effect.map((raw) => Option.fromNullishOr(raw).pipe(Option.flatMap(decode_kept))),
  Effect.catch(() => Effect.succeedNone),
);

const forget = Effect.try({ try: () => sessionStorage.removeItem(key), catch: () => new RequestLost() }).pipe(
  Effect.ignore,
);

export interface Asked {
  readonly request: AppRequest;
  readonly name: string;
  readonly destination: string;
  readonly decline_url: string;
  readonly email: string;
}

export type ConnectView = Data.TaggedEnum<{
  Checking: {};
  Incomplete: {};
  SignIn: {};
  Confirm: { readonly asked: Asked };
  Connecting: { readonly asked: Asked };
  Leaving: { readonly url: string };
  Failed: { readonly message: string };
}>;

export const ConnectView = Data.taggedEnum<ConnectView>();

const message_of = (failure: CoreFailure): string =>
  Match.value(failure).pipe(
    Match.when({ _tag: "ApiFailure", status: 403 }, () => "This account needs its second step first. Sign out, sign in again and connect once more."),
    Match.when({ _tag: "ApiFailure", status: 404 }, () => "Artisan doesn't know this app any more. Remove the connection in the app and add it again."),
    Match.when({ _tag: "ApiFailure", status: 400 }, () => "The app sent a request Artisan can't accept. Remove the connection in the app and add it again."),
    Match.orElse(friendly_error),
  );

const failed = (failure: CoreFailure) => ConnectView.Failed({ message: message_of(failure) });

const signed_out = (failure: CoreFailure) => failure._tag === "ApiFailure" && failure.status === 401;

const check = (request: AppRequest) =>
  Effect.gen(function* () {
    const api = yield* CoreApi;
    const { email } = yield* api.me;
    const { name, destination, decline_url } = yield* api.preview_app(request);
    yield* forget;
    return ConnectView.Confirm({ asked: { request, name, destination, decline_url, email } });
  }).pipe(
    Effect.catch((failure) =>
      signed_out(failure)
        ? keep(request).pipe(
            Effect.as(ConnectView.SignIn()),
            Effect.catch(() => Effect.succeed(ConnectView.Failed({ message: "Sign in to Artisan in this browser, then connect again from the app." }))),
          )
        : Effect.succeed(failed(failure)),
    ),
  );

export const prepare = (url: Query) =>
  Effect.gen(function* () {
    const request = Option.match(app_request_of(url), {
      onNone: () => recall,
      onSome: (found) => Effect.succeedSome(found),
    });
    return yield* Option.match(yield* request, {
      onNone: () => Effect.succeed(ConnectView.Incomplete()),
      onSome: check,
    });
  });

export const connect = (asked: Asked) =>
  Effect.gen(function* () {
    const api = yield* CoreApi;
    const { redirect_url } = yield* api.approve_app(asked.request);
    return ConnectView.Leaving({ url: redirect_url });
  }).pipe(Effect.catch((failure) => Effect.succeed(failed(failure))));

export const sign_in_url = `/auth?${new URLSearchParams({ return_to: "/auth/connect" })}`;
