import { describe, expect, it } from "vitest";
import { checked_email, EmailField, EmailProblem } from "../../../../src/lib/auth/sign-in/view.ts";

describe("checked_email", () => {
  it("asks for an address when nothing was typed", () => {
    expect(checked_email("   ")).toEqual(
      EmailField.Invalid({ email: "", problem: EmailProblem.Missing() }),
    );
  });

  it("flags addresses that cannot be emailed", () => {
    expect(checked_email("ada@")).toEqual(
      EmailField.Invalid({ email: "ada@", problem: EmailProblem.Malformed() }),
    );
    expect(checked_email("ada artisan@x.io")).toEqual(
      EmailField.Invalid({ email: "ada artisan@x.io", problem: EmailProblem.Malformed() }),
    );
  });

  it("accepts a trimmed address", () => {
    expect(checked_email("  ada@artisan.email ")).toEqual(
      EmailField.Filled({ email: "ada@artisan.email" }),
    );
  });
});
