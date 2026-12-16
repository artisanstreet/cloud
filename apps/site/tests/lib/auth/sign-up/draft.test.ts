import { describe, expect, it } from "vitest";
import {
  can_create,
  details_done,
  EmailCode,
  Passkey,
  typed_code,
  typed_username,
  Username,
  type Draft,
} from "../../../../src/lib/auth/sign-up/draft.ts";

const details: Draft = {
  display_name: "Ada Lovelace",
  username: Username.Free({ name: "ada" }),
  code: EmailCode.Confirmed({ code: "482913" }),
  passkey: Passkey.Missing(),
};

describe("sign-up draft", () => {
  it("unlocks the passkey once the details are done, and the account once the passkey is", () => {
    expect([details_done(details), can_create(details)]).toEqual([true, false]);
    expect(can_create({ ...details, passkey: Passkey.Ready() })).toBe(true);
  });

  it.each([
    { ...details, display_name: "  " },
    { ...details, username: Username.Taken({ name: "ada" }) },
    { ...details, code: EmailCode.Rejected() },
  ])("locks the account again when a detail is undone after the passkey", (draft) => {
    expect(can_create({ ...draft, passkey: Passkey.Ready() })).toBe(false);
  });

  it("checks usernames in the form they are stored", () => {
    expect(typed_username(" Ada ")).toEqual(Username.Checking({ name: "ada" }));
    expect(typed_username("_ada")).toEqual(Username.Malformed());
  });

  it("checks a pasted code only once all six digits are there", () => {
    expect(typed_code("482 913")).toEqual(EmailCode.Checking({ code: "482913" }));
    expect(typed_code("48291")).toEqual(EmailCode.Typing());
  });
});
