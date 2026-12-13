import { Effect } from "effect";
import { type Entry, Unavailable, denied, invalid, origin, totp } from "@artisanstreet/passwords";
import type { Browser } from "../../../site/src/lib/passwords/platform.ts";
import { Fill, place } from "./place.ts";

const blocked = () =>
  new Unavailable({ message: "Open the extension from the website’s tab and try again." });
export const active = Effect.gen(function* () {
  const [tab] = yield* Effect.tryPromise({
    try: () => chrome.tabs.query({ active: true, lastFocusedWindow: true }),
    catch: blocked,
  });
  return tab?.id && tab.url ? { id: tab.id, origin: origin(tab.url) } : null;
});

export const fill_tab = (
  expected: string,
  entry: Entry,
  action: "login" | "factor",
  approved?: number,
) =>
  Effect.gen(function* () {
    const login = entry.fields.content;
    const tab = yield* active;
    if (approved !== undefined && tab?.id !== approved)
      return yield* denied("Return to the approved tab.");
    if (
      entry.trashed !== null ||
      login._tag !== "Login" ||
      tab?.origin !== expected ||
      origin(login.website) !== expected
    )
      return yield* denied("Open the exact website saved with this login.");
    const otp = action === "factor" && login.otp ? totp(login.otp, Date.now()) : null;
    if (action === "factor" && !otp)
      return yield* invalid("This login doesn’t have a verification code.");
    const content = otp
      ? Fill.cases.Factor.make({ code: otp.code })
      : Fill.cases.Login.make({ username: login.username, password: login.password });
    const [response] = yield* Effect.tryPromise({
      try: () =>
        chrome.scripting.executeScript({
          target: { tabId: tab.id, frameIds: [0] },
          world: "ISOLATED",
          func: place,
          args: [expected, content],
        }),
      catch: blocked,
    });
    switch (response?.result) {
      case "filled":
        return;
      case "ambiguous":
        return yield* invalid("Select the field you want to fill and try again.");
      case "mismatch":
        return yield* denied("This form doesn’t match the saved website.");
      default:
        return yield* invalid(
          action === "factor"
            ? "No visible verification code field found."
            : "No visible login field found.",
        );
    }
  });

export const browser: Browser = {
  page: Effect.map(active, (tab) => tab?.origin ?? null),
  sync: Effect.asVoid(
    Effect.tryPromise({
      try: () => chrome.tabs.create({ url: chrome.runtime.getURL("index.html#sync") }),
      catch: blocked,
    }),
  ),
  expand: Effect.tryPromise({ try: () => chrome.runtime.openOptionsPage(), catch: blocked }),
  fill: fill_tab,
};
