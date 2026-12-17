import { Context, Data, Effect, Layer } from "effect";

export class AccountsUnavailable extends Data.TaggedError("AccountsUnavailable") {}

export class Accounts extends Context.Service<
  Accounts,
  {
    readonly sign_in: Effect.Effect<void, AccountsUnavailable>;
    readonly exists: (email: string) => Effect.Effect<boolean, AccountsUnavailable>;
    readonly username_free: (name: string) => Effect.Effect<boolean>;
    readonly confirm_code: (email: string, code: string) => Effect.Effect<boolean>;
    readonly create_passkey: Effect.Effect<void>;
    readonly create: Effect.Effect<void>;
  }
>()("auth/Accounts") {
  static readonly unavailable = Layer.succeed(Accounts, {
    sign_in: Effect.fail(new AccountsUnavailable()),
    exists: () => Effect.fail(new AccountsUnavailable()),
    username_free: () => Effect.succeed(false),
    confirm_code: () => Effect.succeed(false),
    create_passkey: Effect.void,
    create: Effect.void,
  });

  static readonly simulated = Layer.succeed(Accounts, {
    sign_in: Effect.sleep("1100 millis"),
    exists: (email) => Effect.succeed(email === "ada@artisan.email").pipe(Effect.delay("650 millis")),
    username_free: (name) => Effect.succeed(name !== "ada").pipe(Effect.delay("550 millis")),
    confirm_code: (_email, code) => Effect.succeed(code !== "000000").pipe(Effect.delay("500 millis")),
    create_passkey: Effect.sleep("1100 millis"),
    create: Effect.sleep("1200 millis"),
  });
}
