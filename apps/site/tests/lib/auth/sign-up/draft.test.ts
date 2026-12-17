import { describe, expect, it } from "vitest";
import {
  can_create,
  details_done,
  EmailCode,
  Passkey,
  typed_username,
  Username,
  username_hint,
  type Draft,
} from "../../../../src/lib/auth/sign-up/draft.ts";

const details: Draft = {
  display_name: "Ada Lovelace",
  username: Username.Free({ name: "ada" }),
  code: EmailCode.Typed({ digits: "482913" }),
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
    { ...details, code: EmailCode.Typed({ digits: "48291" }) },
  ])("locks the account again when a detail is undone after the passkey", (draft) => {
    expect(can_create({ ...draft, passkey: Passkey.Ready() })).toBe(false);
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
