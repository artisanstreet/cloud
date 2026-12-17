import { Data, Effect, Option } from "effect";
import { CoreApi, SecondFactor } from "@artisanstreet/core-client";
import { friendly_error, type SignInFailure } from "./messages.ts";
import { finalize_payload, type LoginState } from "./state.ts";
import { clear_secret, load_secret } from "./storage.ts";

export type FinishProblem = Data.TaggedEnum<{
  CodeRejected: {};
  Failed: { readonly message: string };
}>;

export const FinishProblem = Data.taggedEnum<FinishProblem>();

export type Flow = Data.TaggedEnum<{
  Idle: {};
  Approved: { readonly login: LoginState; readonly error: Option.Option<FinishProblem> };
  Finishing: { readonly login: LoginState };
  Failed: { readonly message: string };
  SignedIn: { readonly destination: string };
}>;

export const Flow = Data.taggedEnum<Flow>();

export type Emit = (flow: Flow) => Effect.Effect<void>;

export const finish_problem = (failure: SignInFailure, factor: SecondFactor): FinishProblem =>
  failure._tag === "ApiFailure" && failure.status === 403 && !SecondFactor.$is("None")(factor)
    ? FinishProblem.CodeRejected()
    : FinishProblem.Failed({ message: friendly_error(failure) });

const finalize = (login: LoginState, factor: SecondFactor) =>
  Effect.gen(function* () {
    const api = yield* CoreApi;
    const secret = yield* load_secret(login.request_id);
    const payload = yield* finalize_payload(login, factor, secret);
    yield* api.finalize_magic_link(payload);
  });

export const complete = (login: LoginState, factor: SecondFactor, destination: string, emit: Emit) =>
  Effect.gen(function* () {
    const api = yield* CoreApi;
    yield* emit(Flow.Finishing({ login }));
    yield* login.phase === "completed" ? Effect.void : finalize(login, factor);
    yield* api.me;
    yield* clear_secret(login.request_id);
    yield* emit(Flow.SignedIn({ destination }));
  }).pipe(
    Effect.catch((failure) =>
      emit(
        login.phase === "completed"
          ? Flow.Failed({ message: friendly_error(failure) })
          : Flow.Approved({ login, error: Option.some(finish_problem(failure, factor)) }),
      ),
    ),
  );

const none = () => Option.none<string>();

export const failure_message = Flow.$match({
  Idle: none,
  Approved: ({ error }) =>
    Option.flatMap(
      error,
      FinishProblem.$match({ CodeRejected: () => Option.none<string>(), Failed: ({ message }) => Option.some(message) }),
    ),
  Finishing: none,
  Failed: ({ message }) => Option.some(message),
  SignedIn: none,
});
