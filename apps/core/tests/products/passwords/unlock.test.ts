import { Effect } from "effect-next";
import { expect, it } from "vitest";
import { api } from "@artisanstreet/passwords/api";
import { Crypto } from "@artisanstreet/passwords";
import { lookup, receive, Unlock } from "@artisanstreet/passwords/exchange";
import {
  approve_unlock,
  finish_unlock,
  inbox,
  remember,
  request_unlock,
  verify_request,
} from "@artisanstreet/passwords/unlock";
import { setup_rig, signup } from "../../helpers/http.ts";

it("delivers an unlock only to the approved ephemeral recipient on a still-linked device", async () => {
  const rig = await setup_rig();
  const account = await signup(rig, "unlock@example.net");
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
      const local = remember(user, browser.device);
      const now = Date.now();
      const forged = yield* request_unlock(remote, { ...local, secret: yield* Crypto.token }, now);
      const bogus = yield* lookup(remote, phone, forged.exchange.id);
      expect(
        yield* Effect.flip(approve_unlock(remote, phone, user, status, bogus, now)),
      ).toHaveProperty("_tag", "Integrity");
      const first = yield* request_unlock(remote, local, now);
      const pending = yield* inbox(remote, phone, user);
      expect(pending?.id).toEqual(first.exchange.id);
      const request = yield* lookup(remote, phone, first.exchange.id);
      const changed = {
        ...request,
        exchange: { ...request.exchange, credential_hash: yield* Crypto.token },
      };
      expect(yield* Effect.flip(verify_request(user, status, changed, now))).toHaveProperty(
        "_tag",
        "Integrity",
      );
      if (request.intent._tag !== "Unlock") return yield* Effect.die("Expected an unlock request");
      const fresh = yield* Crypto.new_exchange;
      const swapped = {
        ...request,
        intent: Unlock.make({ ...request.intent, recipient: fresh.recipient }),
      };
      expect(yield* Effect.flip(verify_request(user, status, swapped, now))).toHaveProperty(
        "_tag",
        "Integrity",
      );
      expect(
        yield* Effect.flip(verify_request(user, status, request, now + 300001)),
      ).toHaveProperty("_tag", "Denied");
      yield* approve_unlock(remote, phone, user, status, request, now);
      const reply = yield* receive(remote, first);
      const opened = yield* finish_unlock(local, first, reply!);
      expect(opened.profile.id).toEqual(user.profile.id);
      expect(yield* Effect.flip(receive(remote, first))).toHaveProperty("_tag", "Invalid");
      const next = yield* request_unlock(remote, local, now);
      expect(yield* Effect.flip(finish_unlock(local, next, reply!))).toHaveProperty(
        "_tag",
        "Integrity",
      );
      yield* remote.revoke(phone, browser.device);
      const updated = yield* remote.status(phone);
      const revoked = yield* lookup(remote, phone, next.exchange.id);
      expect(
        yield* Effect.flip(approve_unlock(remote, phone, user, updated, revoked, now)),
      ).toHaveProperty("_tag", "Denied");
    }),
  );
  await rig.db.close();
});
