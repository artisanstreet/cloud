import { Data, Effect, Schema } from "effect";

export class Invalid extends Data.TaggedError("Invalid")<{ message: string }> {}
export class Integrity extends Data.TaggedError("Integrity")<{ message: string }> {}
export class Denied extends Data.TaggedError("Denied")<{ message: string }> {}
export class Disconnected extends Data.TaggedError("Disconnected")<{ message: string }> {}
export class Conflict extends Data.TaggedError("Conflict")<{ message: string }> {}
export class Unavailable extends Data.TaggedError("Unavailable")<{ message: string }> {}

export type Failure = Invalid | Integrity | Denied | Disconnected | Conflict | Unavailable;
export type Operation<A> = Effect.Effect<A, Failure>;

export const invalid = (message: string) => Effect.fail(new Invalid({ message }));
export const denied = (message: string) => Effect.fail(new Denied({ message }));
export const integrity = (message = "Passwords couldn’t verify the encrypted data.") =>
  Effect.fail(new Integrity({ message }));
export const decode = <S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  input: unknown,
  message: string,
) =>
  Schema.decodeUnknownEffect(schema, { onExcessProperty: "error" })(input).pipe(
    Effect.mapError(() => new Invalid({ message })),
  );
