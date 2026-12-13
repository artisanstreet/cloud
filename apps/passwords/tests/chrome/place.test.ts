import { beforeEach, expect, it, vi } from "vitest";
import { Fill, place } from "../../src/chrome/place.ts";

const login = Fill.cases.Login.make({
  username: "casey@example.net",
  password: "synthetic test only",
});
const factor = Fill.cases.Factor.make({ code: "372601" });
const inputs = () => Array.from(document.querySelectorAll("input"));
const values = () => inputs().map((input) => input.value);

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(HTMLInputElement.prototype, "getClientRects").mockReturnValue([
    new DOMRect(0, 0, 20, 30),
  ] as unknown as DOMRectList);
  vi.spyOn(HTMLInputElement.prototype, "checkVisibility").mockReturnValue(true);
});

it("fills only the visible current login, separating verification and new passwords", () => {
  document.body.innerHTML =
    '<form><input hidden type="password"><input type="email"><input type="password" autocomplete="current-password"><input type="password" autocomplete="new-password"><input autocomplete="one-time-code"></form>';
  expect(place(location.origin, login)).toBe("filled");
  expect(values()).toEqual(["", login.username, login.password, "", ""]);
  expect(place(location.origin, factor)).toBe("filled");
  expect(values().at(-1)).toBe(factor.code);
});

it("rejects a changed tab, alternate submit target or third-party form before typing", () => {
  document.body.innerHTML =
    '<form><input type="email"><input type="password"><button formaction="https://outside.test/">Submit</button></form>';
  expect(place(location.origin, login)).toBe("mismatch");
  document.querySelector("button")!.remove();
  expect(place("https://outside.test", login)).toBe("mismatch");
  document.querySelector("form")!.action = "https://outside.test/";
  expect(place(location.origin, login)).toBe("mismatch");
  expect(values()).toEqual(["", ""]);
});

it("requires focus for ambiguous logins and scopes the username to the selected form", () => {
  document.body.innerHTML = '<form><input name="login"><input type="password"></form>'.repeat(2);
  expect(place(location.origin, login)).toBe("ambiguous");
  inputs().at(-1)!.focus();
  expect(place(location.origin, login)).toBe("filled");
  expect(values()).toEqual(["", "", login.username, login.password]);
});

it("checks a changed destination again after the username input event", () => {
  document.body.innerHTML = '<form><input name="login"><input type="password"></form>';
  inputs()[0]!.addEventListener("input", () => {
    document.querySelector("form")!.action = "https://outside.test/";
  });
  expect(place(location.origin, login)).toBe("mismatch");
  expect(values()[1]).toBe("");
});
