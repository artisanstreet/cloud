import { Effect } from "effect";
import { invalid, origin } from "@artisanstreet/passwords";
import { type Agent, type Use, request_fill, collect } from "@artisanstreet/passwords/agent";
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
    const key = JSON.stringify([site, input.agent, input.thread, input.action]);
    const { remote } = yield* endpoints;
    const channel = threads.get(key);
    const request = yield* request_fill(remote, { ...input, site }, channel);
    const id = request.exchange.id;
    pending.set(id, { request, key, expires: Date.now() + 300000 });
    return channel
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
    const receipt = yield* collect(remote, task.request);
    if (!receipt) return "Waiting for approval in the Chrome extension.";
    pending.delete(id);
    if (receipt.continuation) threads.set(task.key, receipt);
    else threads.delete(task.key);
    return "The extension filled the requested fields on the approved site. Continue the sign-in on that tab.";
  });
