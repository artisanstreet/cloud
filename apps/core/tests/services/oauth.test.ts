import { describe, expect, it } from "vitest";
import { Effect, Either, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "@effect/platform";
import { AppConfigTag, config_from_env } from "../../src/services/deps.ts";
import {
  OauthExchangeError,
  OauthLive,
  OauthTag,
  describe_exchange_error,
  type OauthProvider,
} from "../../src/services/oauth.ts";

const MASTER_KEY = "QkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkI";

const config = config_from_env({
  CORE_ENV: "test",
  CORE_PUBLIC_BASE_URL: "http://test.invalid",
  CORE_JWT_ISSUER: "http://test.invalid",
  CORE_MASTER_KEY: MASTER_KEY,
  GOOGLE_CLIENT_ID: "google-client",
  GOOGLE_CLIENT_SECRET: "google-secret",
  GITHUB_CLIENT_ID: "github-client",
  GITHUB_CLIENT_SECRET: "github-secret" });

type Reply = { readonly status: number; readonly body: unknown };

const provider_answering = (replies: Record<string, Reply>) =>
  HttpClient.make((request) => {
    const reply = replies[request.url];
    if (!reply) throw new Error(`unexpected request to ${request.url}`);
    return Effect.succeed(
      HttpClientResponse.fromWeb(
        request,
        new Response(JSON.stringify(reply.body), { status: reply.status, headers: { "content-type": "application/json" } }),
      ),
    );
  });

const exchange = (provider: OauthProvider, replies: Record<string, Reply>) =>
  Effect.gen(function* () {
    const oauth = yield* OauthTag;
    return yield* oauth.exchange(provider, {
      code: "code-1",
      code_verifier: "verifier-1",
      redirect_uri: "https://artisan.st/auth/oauth/callback" });
  }).pipe(
    Effect.either,
    Effect.provide(
      OauthLive.pipe(
        Layer.provide(
          Layer.mergeAll(Layer.succeed(AppConfigTag, config), Layer.succeed(HttpClient.HttpClient, provider_answering(replies))),
        ),
      ),
    ),
    Effect.runPromise,
  );

const exchange_error = async (provider: OauthProvider, replies: Record<string, Reply>) => {
  const result = await exchange(provider, replies);
  if (Either.isRight(result) || !(result.left instanceof OauthExchangeError)) {
    throw new Error(`expected an OauthExchangeError, got ${JSON.stringify(result)}`);
  }
  return describe_exchange_error(result.left);
};

describe("oauth exchange failures", () => {
  it("names Google's token rejection and its error code", async () => {
    const described = await exchange_error("google", {
      "https://oauth2.googleapis.com/token": {
        status: 401,
        body: { error: "invalid_client", error_description: "The provided client secret is invalid." } } });
    expect(described).toEqual({ provider: "google", step: "token", reason: "rejected", status: 401, provider_error: "invalid_client" });
  });

  it("treats GitHub's 200 response with an error body as a rejection", async () => {
    const described = await exchange_error("github", {
      "https://github.com/login/oauth/access_token": {
        status: 200,
        body: { error: "bad_verification_code", error_description: "The code passed is incorrect or expired." } } });
    expect(described).toEqual({
      provider: "github",
      step: "token",
      reason: "rejected",
      status: 200,
      provider_error: "bad_verification_code" });
  });

  it("names the GitHub step that failed after the token was issued", async () => {
    const described = await exchange_error("github", {
      "https://github.com/login/oauth/access_token": { status: 200, body: { access_token: "gho_1" } },
      "https://api.github.com/user": { status: 200, body: { id: 7, login: "ada", name: null, avatar_url: null } },
      "https://api.github.com/user/emails": { status: 403, body: { message: "Resource not accessible by integration" } } });
    expect(described).toEqual({ provider: "github", step: "emails", reason: "rejected", status: 403, provider_error: null });
  });

  it("keeps provider payloads out of malformed-response descriptions", async () => {
    const described = await exchange_error("github", {
      "https://github.com/login/oauth/access_token": { status: 200, body: { access_token: "gho_1" } },
      "https://api.github.com/user": { status: 200, body: { id: "not-a-number", login: "ada@private.example" } } });
    expect(described).toEqual({ provider: "github", step: "user", reason: "malformed", cause: "ParseError" });
  });

  it("returns the GitHub profile when every step succeeds", async () => {
    const result = await exchange("github", {
      "https://github.com/login/oauth/access_token": { status: 200, body: { access_token: "gho_1" } },
      "https://api.github.com/user": { status: 200, body: { id: 7, login: "ada", name: null, avatar_url: null } },
      "https://api.github.com/user/emails": {
        status: 200,
        body: [
          { email: "old@example.com", primary: false, verified: true },
          { email: "Ada@Example.com", primary: true, verified: true },
        ] } });
    expect(result).toEqual(
      Either.right({ subject: "7", verified_email: "ada@example.com", display_name: "ada", avatar_url: null }),
    );
  });
});
