import { beforeEach, expect, it, vi } from "vitest";
import { Card, Contact } from "@artisanstreet/passwords";
import { Details, place_details, to_details } from "../../src/chrome/details.ts";

const login = Details.cases.Registration.make({
  username: "casey@example.net",
  password: "synthetic value",
});
const payment = to_details(
  Card.make({ holder: "Casey", number: "4111 1111 1111 1111", code: "100", expiry: "02/31" }),
)!;
const person = to_details(
  Contact.make({
    name: "Casey",
    email: "casey@example.net",
    city: "Oslo",
    country: "Norway",
    region: "",
    postal: "1234",
    address: "Example 1\nUnit 2",
    phone: "",
  }),
)!;
const inputs = () =>
  Array.from(
    document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      "input,textarea,select",
    ),
  );
const values = () => inputs().map((field) => field.value);
const fill = (input: Details) => place_details(location.origin, input);
const inspect = Details.cases.Inspect.make({});

beforeEach(() => {
  vi.restoreAllMocks();
  for (const proto of [
    HTMLInputElement.prototype,
    HTMLSelectElement.prototype,
    HTMLTextAreaElement.prototype,
  ]) {
    vi.spyOn(proto, "getClientRects").mockReturnValue([
      new DOMRect(0, 0, 24, 32),
    ] as unknown as DOMRectList);
    vi.spyOn(proto, "checkVisibility").mockReturnValue(true);
  }
});

it("detects registration without reading values and fills only new passwords in that form", () => {
  document.body.innerHTML =
    '<form><input autocomplete="username"><input type="password" autocomplete="current-password"><input type="password" autocomplete="new-password"><input type="password" autocomplete="new-password"><input hidden type="password" autocomplete="new-password"></form>';
  expect(fill(inspect)).toEqual({ signup: true, identity: false, card: false });
  expect(values()).toEqual(["", "", "", "", ""]);
  expect(fill(login)).toBe("filled");
  expect(values()).toEqual([login.username, "", login.password, login.password, ""]);
});

it("requires a focused destination when checkout includes multiple addresses", () => {
  const address = (scope: string) =>
    '<textarea autocomplete="' +
    scope +
    ' address-line1"></textarea><input autocomplete="' +
    scope +
    ' address-line2"><select autocomplete="' +
    scope +
    ' country"><option value=""></option><option value="NO">Norway</option></select>';
  document.body.innerHTML = "<form>" + address("shipping") + address("billing") + "</form>";
  expect(fill(person)).toBe("ambiguous");
  expect(values()).toEqual(["", "", "", "", "", ""]);
  inputs()[3]!.focus();
  expect(fill(person)).toBe("filled");
  expect(values()).toEqual(["", "", "", "Example 1", "Unit 2", "NO"]);
});

it("separates billing from payment and matches numeric month and abbreviated year", () => {
  document.body.innerHTML =
    '<form><input autocomplete="name"><input autocomplete="cc-name"><input autocomplete="cc-number"><select autocomplete="cc-exp-month"><option></option><option value="2">February</option></select><input autocomplete="cc-exp-year" maxlength="2"><input type="password" autocomplete="cc-csc"><input autocomplete="one-time-code"></form>';
  expect(fill(inspect)).toEqual({ signup: false, card: true, identity: true });
  expect(fill(payment)).toBe("filled");
  expect(values()).toEqual(["", "Casey", "4111111111111111", "2", "31", "100", ""]);
});

it("rejects cross-origin destinations and changed fields during a fill", () => {
  document.body.innerHTML =
    '<form><input autocomplete="cc-name"><input autocomplete="cc-number"><input autocomplete="cc-csc"><button formaction="https://third.example.org">Submit</button></form>';
  expect(fill(payment)).toBe("mismatch");
  expect(values()).toEqual(["", "", ""]);
  document.querySelector("button")!.remove();
  inputs()[0]!.addEventListener("input", () => inputs()[1]!.setAttribute("autocomplete", "email"));
  expect(fill(payment)).toBe("mismatch");
  expect(values()).toEqual(["Casey", "", ""]);
});
