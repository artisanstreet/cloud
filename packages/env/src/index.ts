import { Data, Effect, Schema } from "effect";

export interface Environment {}
type Name = [keyof Environment] extends [never] ? string : Extract<keyof Environment, string>;
type Value<Key extends Name> = Key extends keyof Environment ? Environment[Key] : string;

export class MissingVariable extends Data.TaggedError("MissingVariable")<{
  name: string;
  message: string;
}> {}
export class InvalidVariable extends Data.TaggedError("InvalidVariable")<{
  name: string;
  message: string;
}> {}

const formats = Schema.fromJsonString(Schema.Array(Schema.String));
const json = Schema.fromJsonString(Schema.Json);

export const read = <Key extends Name>(
  name: Key,
): Effect.Effect<Value<Key>, MissingVariable | InvalidVariable> =>
  Effect.gen(function* () {
    const value = Object.hasOwn(process.env, name) ? process.env[name] : undefined;
    if (value === undefined)
      return yield* Effect.fail(
        new MissingVariable({
          name,
          message: "Missing " + name + ". Run this process with Artisan Passwords.",
        }),
      );
    const failure = () =>
      new InvalidVariable({ name, message: "Invalid environment format for " + name + "." });
    const keys = yield* Schema.decodeUnknownEffect(formats)(
      process.env.ARTISAN_ENV_JSON ?? "[]",
    ).pipe(Effect.mapError(failure));
    const result = keys.includes(name)
      ? yield* Schema.decodeUnknownEffect(json)(value).pipe(Effect.mapError(failure))
      : value;
    return result as Value<Key>;
  });

export const env = <Key extends Name>(name: Key): Value<Key> => Effect.runSync(read(name));
