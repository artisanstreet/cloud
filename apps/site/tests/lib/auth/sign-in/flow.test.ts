import { describe, expect, it } from "vitest";
import { ApiFailure, SecondFactor, TransportFailure } from "@artisanstreet/core-client";
import { finish_problem, FinishProblem } from "../../../../src/lib/auth/sign-in/flow.ts";
import { friendly_error } from "../../../../src/lib/auth/sign-in/messages.ts";

const forbidden = new ApiFailure({ status: 403, code: "forbidden", message: "second factor required", request_id: "r" });

describe("finish_problem", () => {
  it("treats a refused code as a rejected code", () => {
    expect(finish_problem(forbidden, SecondFactor.Totp({ code: "123456" }))).toEqual(FinishProblem.CodeRejected());
    expect(finish_problem(forbidden, SecondFactor.Recovery({ code: "k7f2" }))).toEqual(FinishProblem.CodeRejected());
  });

  it("keeps the service's reason when no code was sent", () => {
    expect(finish_problem(forbidden, SecondFactor.None())).toEqual(
      FinishProblem.Failed({ message: friendly_error(forbidden) }),
    );
  });

  it("does not blame the code for transport or rate-limit failures", () => {
    const limited = new ApiFailure({ status: 429, code: "rate_limited", message: "slow down", request_id: "r" });
    expect(finish_problem(new TransportFailure(), SecondFactor.Totp({ code: "123456" }))).toEqual(
      FinishProblem.Failed({ message: friendly_error(new TransportFailure()) }),
    );
    expect(finish_problem(limited, SecondFactor.Totp({ code: "123456" }))).toEqual(
      FinishProblem.Failed({ message: friendly_error(limited) }),
    );
  });
});
