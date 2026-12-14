import { Effect } from "effect-next";
import { expect, it } from "vitest";
import { api } from "@artisanstreet/passwords/api";
import {
  Crypto,
  fields,
  Login,
  create_vault,
  change_access,
  change_vault,
  Change,
  new_entry,
} from "@artisanstreet/passwords";
import {
  first_login,
  handoff_link,
  handoff_reference,
  request_fill,
  collect,
  complete,
  authorize,
  permitted,
  follows,
  advance,
  activity,
} from "@artisanstreet/passwords/agent";
import { initial_session } from "@artisanstreet/passwords/session";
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
            otp: { seed: "JBSWY3DPEHPK3PXP", digits: 6, period: 30, algorithm: "SHA1" },
          }),
        ),
        1,
      );
      const initial = yield* create_vault(user, "Team", 1, [entry]);
      const {
        packet: { access },
      } = yield* change_access(user, initial.packet, initial.vault, {
        members: initial.packet.access.members,
        policy: { credentials: "Always", factors: "Always" },
      });
      const pending = yield* request_fill(client, action);
      const first = yield* lookup(client, device, pending.exchange.id);
      const id = pending.exchange.id;
      const session = initial_session(
        user,
        yield* Crypto.lock(user, "a local example passphrase"),
        device,
      );
      const link = handoff_link(action.site + "/login", id)!;
      expect(handoff_reference(link)).toBe(id);
      expect(handoff_reference(link + ".unexpected")).toBeNull();
      expect(handoff_link(action.site + "/login?return=private", id)).toBeNull();
      expect(handoff_link(action.site + "/#route", id)).toBeNull();
      expect(handoff_link("http://example.org/login", id)).toBeNull();
      expect(yield* first_login(client, session, action.site, id)).toBe(id);
      expect(yield* first_login(client, session, "https://other.example.org", id)).toBeNull();
      const now = Date.now();
      const basis = {
        entry,
        access,
        actor: user.profile.id,
        device: device.device,
        tab: 42,
        browsers: [],
      };
      const factor = { ...action, action: "factor" as const };
      expect(yield* Effect.flip(request_fill(client, factor))).toHaveProperty("_tag", "Denied");
      const approve = (credentials: boolean, factors: boolean) =>
        authorize(first, basis, { credentials, factors }, now);
      const ticket = yield* approve(true, false);
      if (!ticket) throw new Error("Missing browser authorization");
      const active = yield* change_vault(
        initial.vault,
        access,
        user.profile.id,
        now,
        activity(first, entry, null, ticket),
      );
      const scope = { ...basis, browsers: active.browsers ?? [] };
      yield* client.decide(device, first.exchange.id, yield* complete(first, ticket));
      const existing = yield* collect(client, pending);
      const repeated = yield* request_fill(client, action, existing!);
      expect(yield* first_login(client, session, action.site, repeated.exchange.id)).toBeNull();
      const waiting = yield* client.waiting(device, existing!.recipient);
      expect(waiting).toEqual([{ id: repeated.exchange.id }]);
      const request = yield* lookup(client, device, waiting[0]!.id);
      expect(permitted(ticket, request, scope, now)).toBe(true);
      expect(permitted(ticket, request, scope, ticket.grant.expires)).toBe(false);
      expect(permitted({ ...ticket, seen: [request.exchange.id] }, request, scope, now)).toBe(
        false,
      );
      expect(permitted({ ...ticket, secret: yield* Crypto.token }, request, scope, now)).toBe(
        false,
      );
      for (const invalid of [
        { ...scope, entry: { ...entry, trashed: now } },
        { ...scope, entry: { ...entry, id: yield* Crypto.id } },
        { ...scope, access: initial.packet.access },
        { ...scope, tab: 84 },
        { ...scope, actor: yield* Crypto.token },
        { ...scope, device: yield* Crypto.id },
        basis,
      ])
        expect(permitted(ticket, request, invalid, now)).toBe(false);
      for (const variant of [
        { thread: "Task 2" },
        { agent: "Different" },
        { site: "https://other.example.org" },
      ]) {
        const next = yield* request_fill(client, { ...action, ...variant }, existing!);
        expect(follows(ticket, yield* lookup(client, device, next.exchange.id), scope, now)).toBe(
          false,
        );
      }
      const pending_factor = yield* request_fill(client, factor, existing!);
      expect(
        yield* first_login(client, session, action.site, pending_factor.exchange.id),
      ).toBeNull();
      const otp = yield* lookup(client, device, pending_factor.exchange.id);
      expect(follows(ticket, otp, scope, now)).toBe(true);
      expect(follows(ticket, otp, { ...scope, tab: 20 }, now)).toBe(false);
      expect(follows(ticket, otp, scope, now + 300000)).toBe(false);
      expect(permitted(ticket, otp, scope, now)).toBe(false);
      const automatic = { ...ticket, grant: { ...ticket.grant, factors: true } };
      expect(permitted(automatic, otp, scope, now)).toBe(false);
      const allowed = { ...scope, browsers: [automatic.grant] };
      expect(permitted(automatic, otp, allowed, now)).toBe(true);
      const after = yield* advance(automatic, otp, allowed, now);
      if (!after) throw Error("Expected repeated login permission");
      expect(follows(after, otp, allowed, now)).toBe(false);
      const stale = yield* request_fill(client, factor, existing!);
      expect(follows(after, yield* lookup(client, device, stale.exchange.id), allowed, now)).toBe(
        false,
      );
      yield* client.decide(device, otp.exchange.id, yield* complete(otp, after));
      const receipt = yield* collect(client, pending_factor);
      expect(yield* Effect.flip(request_fill(client, factor, receipt!))).toHaveProperty(
        "_tag",
        "Denied",
      );
      const single = yield* approve(false, false);
      if (!single) throw Error("Expected single-use follow-up");
      const closed = yield* change_vault(
        active,
        access,
        user.profile.id,
        now + 1,
        Change.RevokeAgents(),
      );
      expect(
        permitted(ticket, request, { ...scope, browsers: closed.browsers ?? [] }, now + 1),
      ).toBe(false);
      const edited = yield* change_vault(
        active,
        access,
        user.profile.id,
        now + 1,
        Change.Trash({ id: entry.id }),
      );
      expect(edited.browsers).toHaveLength(0);
    }),
  );
  await rig.db.close();
});
