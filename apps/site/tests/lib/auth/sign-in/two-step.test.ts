import { Option } from "effect";
import { SecondFactor } from "@artisanstreet/core-client";
import { match_of } from "@artisanstreet/passwords/matching";
import { describe, expect, it } from "vitest";
import {
  factor_of,
  other_ways,
  phone_step_of,
  PhoneStep,
  Way,
} from "../../../../src/lib/auth/sign-in/two-step.ts";

describe("factor_of", () => {
  it("only sends an authenticator code once all six digits are there", () => {
    expect(factor_of(Way.Authenticator(), "48291")).toEqual(Option.none());
    expect(factor_of(Way.Authenticator(), "482913")).toEqual(
      Option.some(SecondFactor.Totp({ code: "482913" })),
    );
  });

  it("keeps dashes, underscores and case in a recovery code", () => {
    expect(factor_of(Way.Recovery(), "aB-9_xYz01-")).toEqual(Option.none());
    expect(factor_of(Way.Recovery(), "aB-9_xYz01-Q")).toEqual(
      Option.some(SecondFactor.Recovery({ code: "aB-9_xYz01-Q" })),
    );
  });

  it("accepts a pasted phone recovery code with stray spaces", () => {
    expect(factor_of(Way.PhoneRecovery(), "  ")).toEqual(Option.none());
    expect(factor_of(Way.PhoneRecovery(), " AST-PHONE-abc ")).toEqual(
      Option.some(SecondFactor.Recovery({ code: "AST-PHONE-abc" })),
    );
  });
});

describe("other_ways", () => {
  it("offers the authenticator beside the phone only when the account has one", () => {
    expect(other_ways(Way.Phone(), { phone: true, authenticator: false })).toEqual([
      Way.PhoneRecovery(),
    ]);
    expect(other_ways(Way.Phone(), { phone: true, authenticator: true })).toEqual([
      Way.Authenticator(),
      Way.PhoneRecovery(),
    ]);
  });

  it("leads back to the phone from its recovery code", () => {
    expect(other_ways(Way.PhoneRecovery(), { phone: true, authenticator: false })).toEqual([
      Way.Phone(),
    ]);
  });
});

describe("phone_step_of", () => {
  const request = {
    id: "k7f2QpXw_9-aRestOfTheRequestIdentifier000000",
    label: "Grace's iPhone",
    totp_enabled: false,
    expires_at: "2027-01-01T00:00:00Z",
  };

  it("shows the number the phone expects while it waits", () => {
    expect(phone_step_of({ ...request, state: "pending" })).toEqual(
      PhoneStep.Waiting({ number: match_of(request.id).answer, device: "Grace's iPhone" }),
    );
  });

  it("treats a used request like an expired one", () => {
    expect(phone_step_of({ ...request, state: "consumed" })).toEqual(PhoneStep.Expired());
  });
});
