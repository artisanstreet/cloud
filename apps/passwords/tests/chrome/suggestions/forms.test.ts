import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { submission, page_state } from "../../../src/chrome/suggestions/forms.ts";

const sign_in =
  '<input autocomplete="username" value="avery"><input type="password" autocomplete="current-password" value="long password">';
const submit = (fields: string, action = "Sign in", destination = "/session") => {
  document.body.innerHTML = `<form method="post" action="${destination}">${fields}<button>${action}</button></form>`;
  return submission(document.querySelector("form")!, document.querySelector("button"));
};

beforeEach(() => {
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([
    new DOMRect(0, 0, 30, 30),
  ] as unknown as DOMRectList);
  vi.spyOn(Element.prototype, "checkVisibility").mockReturnValue(true);
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

it("recognizes an explicit login, a split username step and a login with an inline code", () => {
  const result = { login: { username: "avery", password: "long password" } };
  expect(submit(sign_in)).toEqual(result);
  expect(submit(sign_in + '<input autocomplete="one-time-code" value="983120">')).toEqual(result);
  expect(submit('<input type=email value="avery@example.net">')).toEqual({
    account: "avery@example.net",
  });
  expect(submit('<input type=email value="avery@example.net">', "Subscribe")).toBeNull();
  expect(
    submit('<input type="password" autocomplete="current-password" value="long password">'),
  ).toEqual({ login: { username: "", password: "long password" } });
});

it("ignores payment forms, ambiguous accounts, hidden credentials and cross-site destinations", () => {
  expect(submit(sign_in + '<input autocomplete="cc-csc">')).toBeNull();
  expect(submit(sign_in + "<input type=email>")).toBeNull();
  expect(submit(sign_in + "<input type=password>")).toBeNull();
  expect(submit("<div hidden>" + sign_in + "</div>")).toBeNull();
  expect(submit(sign_in, "Sign in", "https://other.test/")).toBeNull();
  expect(submit(sign_in, "Continue with Google")).toBeNull();
  expect(submit(sign_in, "Sign in using GitHub")).toBeNull();
  expect(submit(sign_in, "Sign in with SSO")).toBeNull();
  expect(submit(sign_in, "Continue", "/oauth/authorize")).toBeNull();
  expect(submit(sign_in, "Sign in", "/login?client_id=app&redirect_uri=/home")).toBeNull();
});

it("prefers a confirmed new password and ignores mismatching confirmation", () => {
  const fresh = '<input type="password" autocomplete="new-password" value="different">';
  expect(submit(sign_in + fresh + fresh, "Change password")).toEqual({
    login: { username: "avery", password: "different", previous: "long password" },
  });
  expect(submit(sign_in + fresh + fresh.replace("different", "mismatch"))).toBeNull();
  expect(submit('<input type=email value="a@example.net">' + fresh, "Create account")).toEqual({
    login: { username: "a@example.net", password: "different" },
  });
});

it("recognizes labeled split logins and explicit registration and change fields without autocomplete", () => {
  expect(submit('<input type=password name=password value="long password">')).toEqual({
    login: { username: "", password: "long password" },
  });
  const repeat = '<input type=password name=confirmPassword value="my password">';
  const password = '<input type=password name=password value="my password">';
  expect(
    submit('<input type=email value="a@example.org">' + password + repeat, "Register"),
  ).toEqual({
    login: { username: "a@example.org", password: "my password" },
  });
  const change =
    '<input type=password name=old_password value="previous"><input type=password name="new_password" value="my password">';
  expect(submit(change + repeat, "Change password")).toEqual({
    login: { username: "", previous: "previous", password: "my password" },
  });
  expect(submit(change + repeat.replace("my password", "different"), "Change password")).toBeNull();
});

it.each([
  '<input type="password" autocomplete="one-time-code" value="abc-def">',
  '<label>Verification code<input type="password" value="abc-def"></label>',
  '<input type="password" aria-label="Security Code" value="abc-def">',
  '<input type="password" id="otpCode" value="abc-def">',
  '<input type="password" name="OTP1" autocomplete="current-password" value="abc-def">',
  '<input type="password" aria-label="Backup key" value="abc-def">',
  '<input type="password" inputmode="numeric" autocomplete="current-password" value="123456789">',
  '<h1>Enter your code</h1><input type=password autocomplete=current-password value="abc-def">',
  '<span id="hint">Recovery code</span><input type="password" aria-labelledby="hint" value="abc-def">',
  '<input type="password" autocomplete="current-password" value="123 456">',
  '<input type="password" autocomplete="current-password" value="١٢٣٤٥٦">',
  '<span id="hint">Check your phone</span><input type=password aria-describedby="hint" value="abc-def">',
  '<h1>Use a recovery key</h1><input type=password autocomplete=current-password value="abc-def">',
  '<input type="password" maxlength="1" value="1">'.repeat(6),
  '<h1>Two-factor authentication</h1><input type=password value="abc-def">',
  '<input type="password" autocomplete="cc-csc" value="123">',
  '<input type=password name="recovery_code" value="abc-def">',
])("never treats a challenge or payment field as a login (%s)", (input) => {
  expect(submit('<input autocomplete=username value="avery">' + input)).toBeNull();
});

it("requires success evidence and waits through forms, failures and challenges", () => {
  const state = (markup: string, navigated = false) => {
    document.body.innerHTML = `<main>${markup}</main>`;
    return page_state(navigated);
  };
  expect(state("<h1>Welcome back</h1>" + sign_in)).toBe("editing");
  expect(state("<h1>Welcome back</h1>" + sign_in, true)).toBe("rejected");
  expect(state("<h1>Account locked</h1><button>Sign out</button>", true)).toBe("rejected");
  expect(state("<h1>Account verification</h1><a href='/bye'>Log out</a>", true)).toBe("challenge");
  expect(state("<h1>Recover account</h1>", true)).toBe("editing");
  expect(state("<h1>Account created</h1>")).toBe("complete");
  expect(state("<p>Loading</p>", true)).toBe("editing");
  expect(state('<p role="alert">Incorrect password</p><button>Sign out</button>', true)).toBe(
    "rejected",
  );
  expect(state('<input autocomplete="one-time-code"><button>Sign out</button>', true)).toBe(
    "challenge",
  );
  expect(state("<h1>Verify your identity</h1><input type=password>")).toBe("challenge");
  expect(state("<main><button>Sign out</button></main>")).toBe("complete");
  expect(state("<h1>Dashboard</h1>", true)).toBe("complete");
});
