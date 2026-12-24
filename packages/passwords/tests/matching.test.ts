import { expect, it } from "vitest";
import { match_of } from "../src/matching.ts";
import { digest } from "../src/protocol.ts";

const matches = Array.from({ length: 3000 }, (_, index) => match_of(digest(String(index))));

it("always offers the answer among three different two-digit numbers", () => {
  for (const { answer, choices } of matches) {
    expect(new Set(choices).size).toBe(3);
    expect(choices).toContain(answer);
    expect(choices.every((number) => number >= 10 && number <= 99)).toBe(true);
  }
});

it("does not give the answer away by its position", () => {
  for (const position of [0, 1, 2]) {
    const share = matches.filter(({ answer, choices }) => choices[position] === answer).length / matches.length;
    expect(share).toBeGreaterThan(0.29);
    expect(share).toBeLessThan(0.38);
  }
});
