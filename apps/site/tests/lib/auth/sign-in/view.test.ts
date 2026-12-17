import { Option } from "effect";
import { describe, expect, it } from "vitest";
import { FinishProblem, Flow } from "../../../../src/lib/auth/sign-in/flow.ts";
import type { LoginState } from "../../../../src/lib/auth/sign-in/state.ts";
import {
  checked_email,
  EmailField,
  EmailProblem,
  FactorKind,
  finish_error_of,
  rejected_message,
} from "../../../../src/lib/auth/sign-in/view.ts";

const login = (totp_required: boolean): LoginState => ({
  request_id: "logreq_1",
  email: "ada@artisan.email",
  expires_at: "2026-10-29T12:00:00Z",
  phase: "email_approved",
  totp_required,
});

describe("checked_email", () => {
  it("asks for an address when nothing was typed", () => {
    expect(checked_email("   ")).toEqual(EmailField.Invalid({ email: "", problem: EmailProblem.Missing() }));
  });

  it("flags addresses that cannot be emailed", () => {
    expect(checked_email("ada@")).toEqual(EmailField.Invalid({ email: "ada@", problem: EmailProblem.Malformed() }));
    expect(checked_email("ada artisan@x.io")).toEqual(
      EmailField.Invalid({ email: "ada artisan@x.io", problem: EmailProblem.Malformed() }),
    );
  });

  it("accepts a trimmed address", () => {
    expect(checked_email("  ada@artisan.email ")).toEqual(EmailField.Filled({ email: "ada@artisan.email" }));
  });
});

describe("finish_error_of", () => {
  it("words a rejected code for the kind on screen", () => {
    const flow = Flow.Approved({ login: login(true), error: Option.some(FinishProblem.CodeRejected()) });
    expect(finish_error_of(flow, FactorKind.Authenticator())).toEqual(
      Option.some(rejected_message(FactorKind.Authenticator())),
    );
  });

  it("falls back to the flow's own failure", () => {
    expect(finish_error_of(Flow.Failed({ message: "nope" }), FactorKind.Recovery())).toEqual(Option.some("nope"));
    expect(finish_error_of(Flow.Finishing({ login: login(true) }), FactorKind.Recovery())).toEqual(Option.none());
  });
});
