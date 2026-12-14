import { Effect } from "effect-next";
import { expect, it } from "vitest";
import { api } from "@artisanstreet/passwords/api";
import { Crypto, Secret } from "@artisanstreet/passwords";
import { lookup, receive } from "@artisanstreet/passwords/exchange";
import { request_project, staging } from "@artisanstreet/passwords/provision";
import {
  introduce,
  connect,
  match_code,
  challenge,
  deliver,
  receive_project,
} from "@artisanstreet/passwords/handoff";
import { setup_rig, signup } from "../../helpers/http.ts";

it("opens an encrypted project only for the matched browser and consumes its delivery once", async () => {
  const rig = await setup_rig();
  const account = await signup(rig, "project-review@example.net");
  const wire: string[] = [];
  const remote = api("https://api.example.net", (url, init) => {
    const request = new Request(url, init);
    if (init.credentials === "include")
      request.headers.set("authorization", "Bearer " + account.token);
    if (typeof init.body === "string") wire.push(init.body);
    return rig.app.fetch(request);
  });
  await Effect.runPromise(
    Effect.gen(function* () {
      const user = yield* Crypto.create_identity;
      const connection = yield* remote.enroll(user, yield* remote.account, "Web browser");
      const scope = { project: "Studio", environment: "Local" };
      const entry = Secret.make({
        ...scope,
        variable: "SERVICE_KEY",
        value: "local synthetic fixture",
        format: "string",
      });
      const submit = request_project(
        remote,
        {
          ...scope,
          agent: "Test client",
          thread: "Setup",
          variables: [entry.variable],
          duration: 120,
        },
        [entry],
      );
      const project = yield* submit;
      const pair = Effect.gen(function* () {
        const pending = yield* introduce(remote, project);
        const review = yield* lookup(remote, connection, pending.exchange.id);
        const browser = yield* connect(remote, connection, review);
        const reply = yield* receive(remote, pending);
        const agent = yield* challenge(pending, reply!);
        expect(match_code(browser)).toEqual(match_code(agent));
        expect(yield* receive_project(remote, connection, browser)).toEqual(null);
        return { agent, browser, pending, reply };
      });
      const first = yield* pair;
      const second = yield* pair;
      expect(yield* Effect.flip(challenge(first.pending, second.reply!))).toHaveProperty(
        "_tag",
        "Integrity",
      );
      expect(yield* Effect.flip(deliver(remote, first.agent, yield* submit, true))).toHaveProperty(
        "_tag",
        "Integrity",
      );
      yield* deliver(remote, first.agent, project, false);
      expect(yield* Effect.flip(receive_project(remote, connection, first.browser))).toHaveProperty(
        "_tag",
        "Denied",
      );
      yield* deliver(remote, second.agent, project, true);
      expect(yield* receive_project(remote, connection, first.browser)).toEqual(null);
      const request = yield* receive_project(remote, connection, second.browser);
      expect(yield* staging(request!)).toEqual([entry]);
      expect(yield* receive_project(remote, connection, second.browser)).toEqual(null);
      expect(wire.join("")).not.toContain(project.binding);
      expect(wire.join("")).not.toContain(entry.value);
    }),
  );
  await rig.db.close();
});
