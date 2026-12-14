import { Data, Schema } from "effect";
import type { Challenge } from "./api.ts";
import { fingerprint } from "./crypto.ts";
import { counter } from "./model.ts";

export const Observation = Schema.Struct({
  id: fingerprint,
  at: counter,
  approved: Schema.Boolean,
  country: Schema.NullOr(Schema.String.check(Schema.isPattern(/^[A-Z]{2}$/))),
  requester: Schema.String.check(Schema.isBetweenLength(1, 120)),
});
export type Observation = typeof Observation.Type;
export const History = Schema.Array(Observation).check(Schema.isMaxLength(32));
export type History = typeof History.Type;

type Decision = Data.TaggedEnum<{
  Routine: {};
  Check: { message: string };
  Pause: { message: string; seconds: number };
  Handled: {};
}>;
export const Decision = Data.taggedEnum<Decision>();
export type Review = Decision;

export const wait_seconds = (decision: Review, opened: number | null, now: number) =>
  decision._tag === "Pause" && opened !== null
    ? Math.max(0, decision.seconds - Math.floor(Math.max(0, now - opened) / 1000))
    : 0;

const day = 86400000;
const minute = 60000;
export const recent_observations = (history: History, now: number) =>
  history.filter((event) => event.at <= now && now - event.at <= 30 * day);
const country_code = (country: string | null) =>
  country && /^[A-Z]{2}$/.test(country) && country !== "XX" ? country : null;
const login = (item: Challenge) =>
  item.action === "email" || item.action === "google" || item.action === "github";

export const record = (
  history: History,
  item: Challenge,
  approved: boolean,
  now: number,
): History => {
  if (!login(item)) return approved ? [] : history;
  const recent = recent_observations(history, now);
  if (recent.some((event) => event.id === item.id)) return recent;
  const entry = Observation.make({
    id: item.id,
    approved,
    at: now,
    country: country_code(item.country),
    requester: item.requester.slice(0, 120) || "Web browser",
  });
  return [entry, ...recent].slice(0, 32);
};

const near = (a: number, b: number) => {
  const diff = Math.abs((a % day) - (b % day));
  return Math.min(diff, day - diff) <= 3 * 60 * minute;
};

export const assess = (history: History, item: Challenge, now: number): Decision => {
  if (!login(item)) return Decision.Routine();
  const recent = recent_observations(history, now);
  if (recent.some((event) => event.id === item.id)) return Decision.Handled();
  const country = country_code(item.country);
  if (
    recent.some(
      (event) =>
        !event.approved &&
        now - event.at < 10 * minute &&
        event.country === country &&
        event.requester === item.requester,
    )
  )
    return Decision.Pause({
      seconds: 20,
      message:
        "You recently declined a request from a similar browser. Check that you started this sign-in.",
    });
  const approved = recent.filter((event) => event.approved);
  if (approved.length < 5) return Decision.Routine();
  const locations = approved.filter((event) => event.country);
  const changed_country = Boolean(
    country && locations.length >= 3 && !locations.some((event) => event.country === country),
  );
  const new_browser = !approved.some((event) => event.requester === item.requester);
  const unusual_hour = !approved.some((event) => near(event.at, now));
  if (changed_country && (new_browser || unusual_hour))
    return Decision.Pause({
      seconds: 20,
      message:
        "This country and " +
        (new_browser ? "browser" : "time") +
        " are unusual for this account. A VPN can affect location. Verify the request on both devices.",
    });
  if (changed_country)
    return Decision.Check({
      message: "This country differs from recent sign-ins. A VPN can affect location.",
    });
  if (new_browser)
    return Decision.Check({ message: "This browser differs from your recent sign-ins." });
  if (unusual_hour) return Decision.Check({ message: "This sign-in is outside your usual hours." });
  return Decision.Routine();
};
