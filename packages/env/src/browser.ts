import { Effect } from "effect";
import { invalid, origin } from "@artisanstreet/passwords";
import {
  type Agent,
  type Use,
  request_fill,
  handoff_link,
  collect,
} from "@artisanstreet/passwords/agent";
import type { Pending } from "@artisanstreet/passwords/exchange";
import { endpoints } from "./workspace.ts";

type Request = { site: string; agent: string; thread: string; action: Use };
const threads = new Map<string, Agent>();
const pending = new Map<string, { request: Pending; key: string; expires: number }>();

const prune = () => {
  const now = Date.now();
  for (const [id, item] of pending) if (item.expires <= now) pending.delete(id);
  for (const [key, item] of threads) if (item.expires <= now) threads.delete(key);
};
export const request = (input: Request) =>
  Effect.gen(function* () {
    prune();
    const site = origin(input.site);
    if (!site || pending.size >= 10)
      return yield* invalid("Choose a secure website and finish existing requests first.");
    const key = JSON.stringify([site, input.agent, input.thread]);
    if ([...pending.values()].some((item) => item.key === key))
      return yield* invalid(
        "Check the previous browser_result before requesting another fill for this sign-in.",
      );
    const { remote } = yield* endpoints;
    const channel = threads.get(key);
    const request = yield* request_fill(remote, { ...input, site }, channel);
    const id = request.exchange.id;
    pending.set(id, { request, key, expires: Date.now() + 300000 });
    if (input.action === "factor" && !channel?.factors)
      return (
        "Open Artisan Passwords on the same Chrome tab to approve the verification code. Use browser_result with request " +
        id +
        "."
      );
    const handoff = handoff_link(input.site, id);
    if (!channel?.credentials && input.action === "login" && handoff)
      return (
        "Open the following sign-in page in Chrome. Ask the user to click Artisan Passwords in that tab and review the fill. The link expires in five minutes.\n" +
        handoff +
        "\nIf the page removes the link fragment, choose Review agent request and paste " +
        id +
        ". Use browser_result to check approval."
      );
    return channel?.credentials || input.action === "factor"
      ? "Sent to the approved tab. Check browser_result with request " +
          id +
          ". If the tab closed or Passwords locked, ask the user to review the same request in the Chrome extension."
      : "On " +
          site +
          ", open the Artisan Passwords extension, choose Review agent request and paste this request code.\n" +
          id +
          "\nThis expires in five minutes. Use browser_result to check for approval.";
  });

export const result = (id: string) =>
  Effect.gen(function* () {
    prune();
    const task = pending.get(id);
    if (!task) return yield* invalid("This request has expired or belongs to another session.");
    const { remote } = yield* endpoints;
    const receipt = yield* collect(remote, task.request).pipe(
      Effect.tapError((error) =>
        Effect.sync(() => {
          if (error._tag !== "Unavailable") {
            pending.delete(id);
            threads.delete(task.key);
          }
        }),
      ),
    );
    if (!receipt) return "Waiting for approval in the Chrome extension.";
    pending.delete(id);
    if (receipt.continuation) threads.set(task.key, receipt);
    else threads.delete(task.key);
    return "The extension filled the requested fields on the approved site. Continue the sign-in on that tab.";
  });
