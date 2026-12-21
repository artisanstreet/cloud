import { ApiFailure } from "@artisanstreet/core-client";
import { describe, expect, it } from "vitest";
import {
  can_create,
  details_done,
  EmailCode,
  Passkey,
  registration_failure,
  RegistrationFailure,
  submission_failure,
  SubmissionFailure,
  typed_username,
  Username,
  username_hint,
  type Draft,
} from "../../../../src/lib/auth/sign-up/draft.ts";

const ready = Passkey.Ready({
  request_id: "pkreq_test",
  credential: { id: "sample", client_data_json: "sample", attestation_object: "sample" },
});

const details: Draft = {
  display_name: "Ada Lovelace",
  username: Username.Free({ name: "ada" }),
  code: EmailCode.Typed({ digits: "482913" }),
  passkey: Passkey.Missing(),
};

describe("sign-up draft", () => {
  it("unlocks the passkey once the details are done, and the account once the passkey is", () => {
    expect([details_done(details), can_create(details)]).toEqual([true, false]);
    expect(can_create({ ...details, passkey: ready })).toBe(true);
  });

  it.each([
    { ...details, display_name: "  " },
    { ...details, username: Username.Taken({ name: "ada" }) },
    { ...details, code: EmailCode.Rejected() },
    { ...details, code: EmailCode.Typed({ digits: "48291" }) },
  ])("locks the account again when a detail is undone after the passkey", (draft) => {
    expect(can_create({ ...draft, passkey: ready })).toBe(false);
  });

  it("checks usernames in the form they are stored", () => {
    expect(typed_username(" Ada ")).toEqual(Username.Checking({ name: "ada" }));
    expect(typed_username("@ada")).toEqual(Username.Checking({ name: "ada" }));
    expect(typed_username("_ada")).toEqual(Username.Malformed());
  });

  it("names the rule a malformed username breaks", () => {
    expect(username_hint("@_ada", typed_username("@_ada"))).toBe("Start with a letter or number");
    expect(username_hint("ada!", typed_username("ada!"))).toBe("Letters, numbers, - and _");
  });
});

const failure = (status: number) =>
  new ApiFailure({ status, code: "issue", message: "", request_id: "r" });

it("keeps an existing email separate from a last-second username collision", () => {
  expect(registration_failure(failure(409))).toEqual(RegistrationFailure.Existing());
  expect(submission_failure(failure(409))).toEqual(SubmissionFailure.UsernameTaken());
  expect(submission_failure(failure(403))).toEqual(SubmissionFailure.Existing());
});

it("distinguishes a code the user can correct from one that must be replaced", () => {
  expect(registration_failure(failure(401))).toEqual(RegistrationFailure.WrongCode());
  expect(registration_failure(failure(410))).toEqual(RegistrationFailure.Expired());
  expect(registration_failure(failure(503))).toEqual(RegistrationFailure.Retry());
  expect(submission_failure(failure(401))).toEqual(SubmissionFailure.Expired());
});
