import { Data, Effect, Match, Option, Schema } from "effect";
import { Base64url32, CoreApi, type CoreFailure } from "@artisanstreet/core-client";
import { friendly_error } from "../sign-in/messages.ts";

const is_challenge = Schema.is(Base64url32);

const name_limit = 64;

const printable = (value: string) => value.replace(/[\u0000-\u001f\u007f]/g, "").trim();

export interface RemoteRequest {
  readonly challenge: string;
  readonly name: Option.Option<string>;
}

interface Query {
  readonly searchParams: { readonly get: (name: string) => string | null };
}

export const remote_request_of = (url: Query): Option.Option<RemoteRequest> =>
  Option.fromNullishOr(url.searchParams.get("challenge")).pipe(
    Option.filter(is_challenge),
    Option.map((challenge) => ({
      challenge,
      name: Option.fromNullishOr(url.searchParams.get("name")).pipe(
        Option.map(printable),
        Option.filter((name) => name.length > 0 && name.length <= name_limit),
      ),
    })),
  );

export const confirmation_code = (challenge: string) =>
  Effect.promise(() => crypto.subtle.digest("SHA-256", new TextEncoder().encode(challenge))).pipe(
    Effect.map((digest) => new DataView(digest).getUint32(0) % 1_000_000),
    Effect.map((number) => number.toString().padStart(6, "0")),
    Effect.map((digits) => `${digits.slice(0, 3)} ${digits.slice(3)}`),
  );

export type RemoteView = Data.TaggedEnum<{
  Incomplete: {};
  Checking: {};
  SignIn: {};
  Confirm: { readonly email: string; readonly code: string };
  Approving: { readonly email: string; readonly code: string };
  Approved: {};
  Failed: { readonly message: string };
}>;

export const RemoteView = Data.taggedEnum<RemoteView>();

const signed_out = (failure: CoreFailure) => failure._tag === "ApiFailure" && failure.status === 401;

const approval_error = (failure: CoreFailure): string =>
  Match.value(failure).pipe(
    Match.when({ _tag: "ApiFailure", status: 403 }, () => "This account needs its second step first. Sign out, sign in again and approve once more."),
    Match.when({ _tag: "ApiFailure", status: 401 }, () => "This sign-in was already used or has expired. Start again on the device."),
    Match.orElse(friendly_error),
  );

export const prepare = (request: RemoteRequest) =>
  Effect.gen(function* () {
    const api = yield* CoreApi;
    const me = yield* api.me;
    const code = yield* confirmation_code(request.challenge);
    return RemoteView.Confirm({ email: me.email, code });
  }).pipe(
    Effect.catch((failure) =>
      Effect.succeed(signed_out(failure) ? RemoteView.SignIn() : RemoteView.Failed({ message: friendly_error(failure) })),
    ),
  );

export const approve = (request: RemoteRequest) =>
  Effect.gen(function* () {
    const api = yield* CoreApi;
    yield* api.approve_remote_sign_in(request.challenge);
    return RemoteView.Approved();
  }).pipe(Effect.catch((failure) => Effect.succeed(RemoteView.Failed({ message: approval_error(failure) }))));

export const sign_in_url = (path: string) => `/auth?${new URLSearchParams({ return_to: path })}`;
