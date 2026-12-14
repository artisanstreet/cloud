import { Effect } from "effect";
import { type Entry, Unavailable, denied, invalid, origin, totp } from "@artisanstreet/passwords";
import { handoff_reference } from "@artisanstreet/passwords/agent";
import type { Browser } from "../../../site/src/lib/passwords/platform.ts";
import { Details, to_details, place_details } from "./details.ts";
import { Fill, place } from "./place.ts";

const blocked = () =>
  new Unavailable({ message: "Open the extension from the website’s tab and try again." });
export const active = Effect.gen(function* () {
  const [tab] = yield* Effect.tryPromise({
    try: () => chrome.tabs.query({ active: true, lastFocusedWindow: true }),
    catch: blocked,
  });
  return tab?.id && tab.url
    ? { id: tab.id, origin: origin(tab.url), reference: handoff_reference(tab.url) }
    : null;
});

import type { CodeValue } from "@artisanstreet/passwords/codes";
export const fill_tab = (
  expected: string,
  entry: Entry,
  action: "login" | "factor",
  approved?: number,
  phone?: CodeValue,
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
    const otp =
      action !== "factor"
        ? null
        : login.authenticator && phone && phone.expires > Date.now()
          ? phone
          : login.otp
            ? totp(login.otp, Date.now())
            : null;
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

const details = (site: string, content: Details) =>
  Effect.gen(function* () {
    const tab = yield* active;
    if (!tab || tab.origin !== site) return yield* denied("Switch back to the matching website.");
    const [result] = yield* Effect.tryPromise({
      try: () =>
        chrome.scripting.executeScript({
          target: { tabId: tab.id, frameIds: [0] },
          world: "ISOLATED",
          func: place_details,
          args: [site, content],
        }),
      catch: blocked,
    });
    return result?.result;
  });

export const browser: Browser = {
  inspect: (site) =>
    Effect.map(details(site, Details.cases.Inspect.make({})), (result) =>
      typeof result === "object" ? result : null,
    ),
  details: (site, content) =>
    Effect.gen(function* () {
      if (content._tag === "Login" && origin(content.website) !== site)
        return yield* denied("Open the exact website saved with this login.");
      const data = to_details(content);
      if (!data) return yield* invalid("Select an address, card or new login.");
      const result = yield* details(site, data);
      switch (result) {
        case "filled":
          return;
        case "ambiguous":
          return yield* invalid("Select the form to fill before opening Passwords.");
        case "mismatch":
          return yield* denied("This form has changed or submits to another website.");
        default:
          return yield* invalid("No matching fields are visible on this page.");
      }
    }),
  page: Effect.map(active, (tab) => tab?.origin ?? null),
  reference: (site) => Effect.map(active, (tab) => (tab?.origin === site ? tab.reference : null)),
  sync: Effect.asVoid(
    Effect.tryPromise({
      try: () => chrome.tabs.create({ url: chrome.runtime.getURL("index.html#sync") }),
      catch: blocked,
    }),
  ),
  expand: Effect.tryPromise({ try: () => chrome.runtime.openOptionsPage(), catch: blocked }),
  fill: (site, entry, action, code) => fill_tab(site, entry, action, undefined, code),
};
