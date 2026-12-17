import { Context, Data, Effect, Layer } from "effect";

export class AccountsUnavailable extends Data.TaggedError("AccountsUnavailable") {}

export class CodeRejected extends Data.TaggedError("CodeRejected") {}

export interface NewAccount {
  readonly email: string;
  readonly code: string;
  readonly display_name: string;
  readonly username: string;
}

export class Accounts extends Context.Service<
  Accounts,
  {
    readonly sign_in: Effect.Effect<void, AccountsUnavailable>;
    readonly exists: (email: string) => Effect.Effect<boolean, AccountsUnavailable>;
    readonly username_free: (name: string) => Effect.Effect<boolean>;
    readonly create_passkey: Effect.Effect<void>;
    readonly create: (account: NewAccount) => Effect.Effect<void, AccountsUnavailable | CodeRejected>;
  }
>()("auth/Accounts") {
  static readonly unavailable = Layer.succeed(Accounts, {
    sign_in: Effect.fail(new AccountsUnavailable()),
    exists: () => Effect.fail(new AccountsUnavailable()),
    username_free: () => Effect.succeed(false),
    create_passkey: Effect.void,
    create: () => Effect.fail(new AccountsUnavailable()),
  });

  static readonly simulated = Layer.succeed(Accounts, {
    sign_in: Effect.sleep("1100 millis"),
    exists: (email) => Effect.succeed(email === "ada@artisan.email").pipe(Effect.delay("650 millis")),
    username_free: (name) => Effect.succeed(name !== "ada").pipe(Effect.delay("550 millis")),
    create_passkey: Effect.sleep("1100 millis"),
    create: ({ code }) =>
      Effect.sleep("1200 millis").pipe(
        Effect.andThen(code === "000000" ? Effect.fail(new CodeRejected()) : Effect.void),
      ),
  });
}
