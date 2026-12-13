import { Effect } from "effect-next";
import { expect, it } from "vitest";
import { api } from "@artisanstreet/passwords/api";
import {
  Crypto,
  fields,
  Login,
  create_vault,
  change_access,
  new_entry,
} from "@artisanstreet/passwords";
import {
  request_fill,
  collect,
  complete,
  authorize,
  permitted,
} from "@artisanstreet/passwords/agent";
import { lookup } from "@artisanstreet/passwords/exchange";
import { setup_rig, signup } from "../../helpers/http.ts";

it("scopes a paired browser channel to one item, site, action, thread and lifetime", async () => {
  const rig = await setup_rig();
  const account = await signup(rig, "browser@example.net");
  const client = api("https://api.example.net", (url, init) => {
    const request = new Request(url, init);
    if (init.credentials === "include")
      request.headers.set("authorization", "Bearer " + account.token);
    return rig.app.fetch(request);
  });
  await Effect.runPromise(
    Effect.gen(function* () {
      const user = yield* Crypto.create_identity;
      const device = yield* client.enroll(user, yield* client.account, "Chrome");
      const action = {
        site: "https://example.org",
        agent: "Assistant",
        thread: "Task 1",
        action: "login" as const,
      };
      const entry = yield* new_entry(
        fields(
          "Website",
          Login.make({
            username: "user",
            password: "example-password",
            website: action.site,
            otp: null,
          }),
        ),
        1,
      );
      const initial = yield* create_vault(user, "Team", 1, [entry]);
      const {
        packet: { access },
      } = yield* change_access(user, initial.packet, initial.vault, {
        members: initial.packet.access.members,
        policy: { credentials: "Always", factors: "Never" },
      });
      const pending = yield* request_fill(client, action);
      const first = yield* lookup(client, device, pending.exchange.id);
      const ticket = yield* authorize(
        first,
        { tab: 42, entry: entry.id, vault: access.vault },
        rig.now(),
      );
      yield* client.decide(device, first.exchange.id, yield* complete(first, ticket));
      const existing = yield* collect(client, pending);
      const repeated = yield* request_fill(client, action, existing!);
      const waiting = yield* client.waiting(device, existing!.recipient);
      expect(waiting).toEqual([{ id: repeated.exchange.id }]);
      const request = yield* lookup(client, device, waiting[0]!.id);
      const now = rig.now();
      expect(permitted(ticket, request, access, entry, now)).toBe(true);
      expect(permitted(ticket, request, access, entry, ticket.expires)).toBe(false);
      expect(
        permitted({ ...ticket, seen: [request.exchange.id] }, request, access, entry, now),
      ).toBe(false);
      expect(
        permitted({ ...ticket, secret: yield* Crypto.token }, request, access, entry, now),
      ).toBe(false);
      expect(permitted(ticket, request, initial.packet.access, entry, now)).toBe(false);
      expect(permitted(ticket, request, access, { ...entry, trashed: now }, now)).toBe(false);
      for (const variant of [
        { thread: "Task 2" },
        { action: "factor" as const },
        { site: "https://other.example.org" },
      ]) {
        const next = yield* request_fill(client, { ...action, ...variant }, existing!);
        expect(
          permitted(ticket, yield* lookup(client, device, next.exchange.id), access, entry, now),
        ).toBe(false);
      }
    }),
  );
  await rig.db.close();
});
