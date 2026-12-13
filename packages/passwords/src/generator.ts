import { Effect } from "effect";
import { invalid } from "./error.ts";

const lower = "abcdefghijkmnopqrstuvwxyz";
const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const digits = "23456789";
const symbols = "!#$%&()*+,-./:;<=>?@[]^_{|}~";
export interface Recipe {
  readonly length: number;
  readonly uppercase: boolean;
  readonly numbers: boolean;
  readonly symbols: boolean;
}
export const strong: Recipe = { length: 24, uppercase: true, numbers: true, symbols: true };

const choose = (count: number) => {
  const limit = 256 - (256 % count);
  const value = new Uint8Array(1);
  do crypto.getRandomValues(value);
  while (value[0]! >= limit);
  return value[0]! % count;
};

export const generate = (recipe: Recipe = strong) =>
  Effect.gen(function* () {
    if (!Number.isInteger(recipe.length) || recipe.length < 8 || recipe.length > 128)
      return yield* invalid("Use between 8 and 128 characters.");
    const groups = [
      lower,
      recipe.uppercase && upper,
      recipe.numbers && digits,
      recipe.symbols && symbols,
    ].filter((s): s is string => Boolean(s));
    const alphabet = groups.join("");
    return yield* Effect.sync(() => {
      const result = groups.map((group) => group[choose(group.length)]!);
      while (result.length < recipe.length) result.push(alphabet[choose(alphabet.length)]!);
      for (let i = result.length - 1; i > 0; i--) {
        const j = choose(i + 1);
        const value = result[j]!;
        result[j] = result[i]!;
        result[i] = value;
      }
      return result.join("");
    });
  });
