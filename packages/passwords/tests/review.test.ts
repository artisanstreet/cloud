import { expect, it } from "vitest";
import { Challenge } from "../src/api.ts";
import { assess, record, wait_seconds, type History } from "../src/review.ts";
import { digest } from "../src/protocol.ts";

const day = 86400000;
const afternoon = Date.UTC(2026, 5, 25, 15);
const challenge = (id: number, requester = "Firefox · Linux", country: string | null = "NO") =>
  Challenge.make({
    id: digest(String(id)),
    device_id: "399f44f3-9950-45df-9673-d75900caf3a1",
    requester,
    country,
    action: "email",
    email: "example@example.org",
    factor_id: digest("signer"),
    recovery_hash: null,
    expires_at: new Date(afternoon + 300000).toISOString(),
  });
const familiar = Array.from({ length: 6 }, (_, i) => i + 1).reduce<History>(
  (acc, i) => record(acc, challenge(i), true, afternoon - (7 - i) * day),
  [],
);

it("learns only from approvals, checks single changes and delays unexpected combinations", () => {
  const different = challenge(10, "Safari · Mac", "AU");
  expect(assess(familiar.slice(0, 4), different, afternoon)._tag).toBe("Routine");
  expect(assess(familiar, challenge(8), afternoon)._tag).toBe("Routine");
  expect(assess(familiar, challenge(9, undefined, "AU"), afternoon)._tag).toBe("Check");
  expect(assess(familiar, challenge(9, undefined, null), afternoon)._tag).toBe("Routine");
  expect(assess(familiar, different, afternoon)._tag).toBe("Pause");
  expect(assess(familiar, challenge(9, undefined, "AU"), afternoon + day / 2)._tag).toBe("Pause");
  expect(assess(familiar, different, afternoon + 31 * day)._tag).toBe("Routine");
  const midnight = familiar.map((e) => ({ ...e, at: e.at + day / 3 }));
  expect(assess(midnight, challenge(9), afternoon + 10 * 3600000)._tag).toBe("Routine");
});

it("recognizes a replay, pauses after a recent decline and clears local decisions when disabled", () => {
  const item = challenge(12);
  const declined = record([], item, false, afternoon);
  expect(assess(declined, item, afternoon)._tag).toBe("Handled");
  const warning = assess(declined, challenge(13), afternoon);
  expect(warning._tag).toBe("Pause");
  expect(wait_seconds(warning, afternoon, afternoon - 990)).toBe(20);
  expect(wait_seconds(warning, afternoon, afternoon + 19999)).toBe(1);
  expect(wait_seconds(warning, afternoon, afternoon + 20000)).toBe(0);
  expect(assess(declined, challenge(13), afternoon + 660000)._tag).toBe("Routine");
  expect(record(declined, item, true, afternoon)).toEqual(declined);
  expect(record(declined, { ...item, action: "disable" }, true, afternoon)).toEqual([]);
  const many = Array.from({ length: 50 }, (_, i) => i).reduce<History>(
    (acc, i) => record(acc, challenge(i), true, afternoon + i),
    [],
  );
  expect(many).toHaveLength(32);
  expect(many[0]?.id).toBe(challenge(49).id);
});
