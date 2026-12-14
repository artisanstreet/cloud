import { Effect } from "effect-next";
import { expect, it } from "vitest";
import { api } from "@artisanstreet/passwords/api";
import {
  Crypto,
  fields,
  Login,
  new_entry,
  change_access,
  create_vault,
} from "@artisanstreet/passwords";
import { code_policy } from "@artisanstreet/passwords/agent";
import {
  target_for,
  resolve_target,
  inspect_code,
  request_code,
  seal_code,
  finish_code,
} from "@artisanstreet/passwords/codes";
import { initial_session } from "@artisanstreet/passwords/session";
import { lookup, receive, Code } from "@artisanstreet/passwords/exchange";
import { inbox } from "@artisanstreet/passwords/unlock";
import { setup_rig, signup } from "../../helpers/http.ts";

it("binds a phone code to a linked requester, login and active agent grant and rejects replay", async () => {
  const rig = await setup_rig();
  const account = await signup(rig, "codes@example.net");
  const remote = api("https://api.example.net", (url, init) => {
    const request = new Request(url, init);
    if (init.credentials === "include")
      request.headers.set("authorization", "Bearer " + account.token);
    return rig.app.fetch(request);
  });
  await Effect.runPromise(
    Effect.gen(function* () {
      const user = yield* Crypto.create_identity;
      const signed = yield* remote.account;
      const phone = yield* remote.enroll(user, signed, "Android");
      const browser = yield* remote.enroll(user, signed, "Chrome extension");
      const status = yield* remote.status(phone);
      const now = Date.now();
      const login = Login.make({
        username: "demo",
        website: "https://example.org/login",
        password: "fixture",
        otp: null,
        authenticator: { id: yield* Crypto.id, owner: user.profile.id, digits: 6, period: 30 },
      });
      const entry = yield* new_entry(fields("Example", login), now);
      const initial = yield* create_vault(user, "Private", now, [entry]);
      const local = yield* change_access(user, initial.packet, initial.vault, {
        members: initial.packet.access.members,
        policy: { credentials: "Always", factors: "Always" },
      });
      const access = local.packet.access;
      const grant = {
        id: yield* Crypto.token,
        actor: user.profile.id,
        device: browser.device,
        agent: "Assistant",
        thread: "Design",
        site: "https://example.org",
        entry: entry.id,
        credentials: true,
        factors: false,
        expires: now + 90000,
      };
      const session = {
        ...initial_session(user, yield* Crypto.lock(user, "a local example passphrase"), phone),
        status,
        vaults: [{ ...local, vault: { ...local.vault, browsers: [grant] }, base: null }],
      };
      expect(code_policy(access, entry)).toEqual("Ask");
      const target = yield* target_for(user, access.vault, entry, grant.id);
      const { key } = yield* resolve_target(session, target, browser.device, now);
      expect(
        yield* Effect.flip(resolve_target(session, target, browser.device, grant.expires)),
      ).toHaveProperty("_tag", "Denied");
      expect(yield* Effect.flip(resolve_target(session, target, phone.device, now))).toHaveProperty(
        "_tag",
        "Denied",
      );
      const renamed = {
        ...entry,
        fields: fields("Example", Login.make({ ...login, username: "different" })),
      };
      const changed = yield* target_for(user, access.vault, renamed, null);
      expect(
        yield* Effect.flip(resolve_target(session, changed, browser.device, now)),
      ).toHaveProperty("_tag", "Denied");
      const pending = yield* request_code(remote, user, browser.device, target, now);
      expect(pending.exchange.intent).not.toContain(target.handle);
      expect((yield* inbox(remote, phone, user))?.code).toEqual(target);
      const request = yield* lookup(remote, phone, pending.exchange.id);
      if (request.intent._tag !== "Code") return yield* Effect.die("expected a code request");
      const modified = {
        ...request,
        intent: Code.make({ ...request.intent, recipient: (yield* Crypto.new_exchange).recipient }),
      };
      expect(yield* Effect.flip(inspect_code(user, status, modified, now))).toHaveProperty(
        "_tag",
        "Integrity",
      );
      expect(yield* Effect.flip(inspect_code(user, status, request, now + 120001))).toHaveProperty(
        "_tag",
        "Denied",
      );
      const value = { code: "051382", expires: (Math.floor(now / 30000) + 1) * 30000 };
      const box = yield* seal_code(user, request, value, now);
      yield* remote.decide(phone, pending.exchange.id, box);
      const received = yield* receive(remote, pending);
      expect(yield* finish_code(user, pending, received!, key, now)).toEqual(value);
      expect(yield* Effect.flip(receive(remote, pending))).toHaveProperty("_tag", "Invalid");
      expect(
        yield* Effect.flip(finish_code(user, pending, received!, key, value.expires)),
      ).toHaveProperty("_tag", "Denied");
      const next = yield* request_code(remote, user, browser.device, target, now);
      expect(yield* Effect.flip(finish_code(user, next, received!, key, now))).toHaveProperty(
        "_tag",
        "Integrity",
      );
      yield* remote.revoke(phone, browser.device);
      expect(
        yield* Effect.flip(inspect_code(user, yield* remote.status(phone), request, now)),
      ).toHaveProperty("_tag", "Denied");
    }),
  );
  await rig.db.close();
});
