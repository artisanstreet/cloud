import { Effect } from "effect";
import { expect, it, vi } from "vitest";
import { generate, passphrase } from "../src/generator.ts";
import { wordlist } from "../src/words.ts";

it("discards incomplete ranges before word selection and preserves independent repeats", () => {
  const words = wordlist();
  const stream = [65535, 62207, 62208, 0, 1, 2, 2, 3];
  using random = vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => {
    const value = stream.shift();
    if (value === undefined || !(array instanceof Uint16Array)) throw new Error("Unexpected draw");
    array[0] = value;
    return array;
  });
  const value = Effect.runSync(passphrase(6, "_"));
  expect(value.split("_")).toEqual([
    words.at(-1),
    words[0],
    words[1],
    words[2],
    words[2],
    words[3],
  ]);
  expect(random).toHaveBeenCalledTimes(8);
});

it("honors character restrictions and rejects fractional or out-of-range choices", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const restricted = yield* generate({
        length: 24,
        numbers: true,
        symbols: false,
        uppercase: true,
      });
      expect(restricted).toMatch(/^(?=.*[A-Z])(?=.*[a-z])(?=.*[2-9])[A-Za-z2-9]{24}$/);
      for (const length of [5, 6.5, 13, Number.NaN])
        expect(yield* Effect.flip(passphrase(length))).toHaveProperty("_tag", "Invalid");
    }),
  ));
