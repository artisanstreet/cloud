import { Match } from "effect";
import type { PasskeyUnavailable } from "./actions.ts";
import type { CoreFailure } from "@artisanstreet/core-client";

export const friendly_error = (failure: CoreFailure | PasskeyUnavailable): string =>
  Match.valueTags(failure, {
    PasskeyUnavailable: () =>
      "No passkey was added. Try again or choose a different device or password manager.",
    ApiFailure: ({ status, message }) =>
      Match.value(status).pipe(
        Match.when(403, () => "Check your authenticator code. If you use phone approval, sign in again with your phone."),
        Match.when(429, () => "That was a lot of attempts. Wait a minute, then try again."),
        Match.when(
          (code) => code >= 500,
          () => "Our account service hit an error on its side. Try again in a moment.",
        ),
        Match.orElse(() => message),
      ),
    TransportFailure: () =>
      "We couldn't reach the account service. Check your connection and try again.",
    DecodeFailure: () =>
      "The account service answered with something we couldn't read. Try again in a moment.",
    InvalidRequest: () => "We couldn't put that request together. Reload the page and try again.",
  });
