import { Effect } from "effect-next";
import { expect, it } from "vitest";
import { api } from "@artisanstreet/passwords/api";
import { Crypto, Change, Secret, fields } from "@artisanstreet/passwords";
import { add_vault, edit, initial_session, sync } from "@artisanstreet/passwords/session";
import { lookup, receive } from "@artisanstreet/passwords/exchange";
import {
  request_project,
  request_link,
  prepare,
  private_project,
  staging,
  accept,
  refresh_project,
} from "@artisanstreet/passwords/provision";
import { encode_license, parse_license } from "@artisanstreet/passwords/grants";
import { setup_rig, signup } from "../../helpers/http.ts";

it("keeps uploads encrypted and grants exactly the requested names until withdrawal or expiry", async () => {
  const rig = await setup_rig();
  const account = await signup(rig, "workspace@example.net");
  const sent: string[] = [];
  const client = api("https://api.example.net", (url, init) => {
    const request = new Request(url, init);
    if (init.credentials === "include")
      request.headers.set("authorization", "Bearer " + account.token);
    if (typeof init.body === "string") sent.push(init.body);
    return rig.app.fetch(request);
  });
  await Effect.runPromise(
    Effect.gen(function* () {
      const user = yield* Crypto.create_identity;
      const connection = yield* client.enroll(user, yield* client.account, "Test");
      const lock = yield* Crypto.lock(user, "project test key");
      const original = yield* add_vault(initial_session(user, lock, connection), "Work", 1);
      const local = original.vaults[0]!;
      const id = local.packet.access.vault;
      const variable = (name: string, value: string) =>
        Secret.make({
          project: "Site",
          environment: "Local",
          variable: name,
          value,
          format: "string",
        });
      const pending = yield* request_project(
        client,
        {
          project: "Site",
          environment: "Local",
          agent: "Tests",
          thread: "Test task",
          variables: ["SESSION_KEY"],
          duration: 60,
        },
        [variable("SESSION_KEY", "a synthetic environment variable")],
      );
      expect(yield* Effect.flip(lookup(client, connection, pending.exchange.id))).toMatchObject({
        _tag: "Denied",
      });
      const request = yield* lookup(
        client,
        connection,
        request_link("https://example.org", pending),
      );
      const now = rig.now();
      expect(yield* Effect.flip(prepare(original, id, request, 60, now))).toMatchObject({
        _tag: "Denied",
      });
      const upload = yield* staging(request);
      const proposed = yield* private_project(original, request, upload, now);
      expect(proposed).toBeDefined();
      const connected = { ...original, vaults: [...original.vaults, proposed!] };
      const approved = yield* prepare(connected, proposed!.packet.access.vault, request, 60, now);
      expect(approved.next.vaults[0]).toEqual(local);
      expect(
        approved.next.vaults[1]!.vault.grants[0]!.entries.map((entry) => entry.variable),
      ).toEqual(["SESSION_KEY"]);
      expect(yield* private_project(approved.next, request, upload, now)).toBeNull();
      expect(yield* private_project(original, request, [], now)).toBeNull();
      const setup = yield* request_project(
        client,
        {
          project: "Site",
          environment: "Local",
          agent: "Tests",
          thread: "Fill template",
          variables: ["SESSION_KEY", "EXTRA"],
          duration: 60,
          setup: true,
        },
        [],
      );
      const template = yield* lookup(
        client,
        connection,
        request_link("https://example.org", setup),
      );
      const private_setup = yield* private_project(original, template, [], now);
      expect(private_setup).toBeDefined();
      const vault = proposed!.packet.access.vault;
      const extra = variable("EXTRA", "only in approvals");
      expect(yield* Effect.flip(prepare(approved.next, vault, template, 0, now))).toHaveProperty(
        "_tag",
        "Denied",
      );
      expect(
        yield* Effect.flip(
          prepare(approved.next, vault, template, 0, now, false, [
            extra,
            variable("SESSION_KEY", "overwrite"),
          ]),
        ),
      ).toHaveProperty("_tag", "Denied");
      expect(
        yield* Effect.flip(
          prepare(approved.next, vault, template, 0, now, false, [variable("OTHER", "extra")]),
        ),
      ).toHaveProperty("_tag", "Denied");
      const completed = yield* prepare(approved.next, vault, template, 0, now, false, [extra]);
      const resolved = yield* accept(setup, completed.box);
      expect(resolved.secrets.map((item) => item.value)).toEqual([
        "a synthetic environment variable",
        "only in approvals",
      ]);
      expect(
        yield* Effect.flip(prepare(approved.next, vault, request, 0, now, false, [extra])),
      ).toHaveProperty("_tag", "Denied");
      const enabled = yield* edit(
        original,
        id,
        Change.Audit({ action: "Enable grants", subject: "Work" }),
        now,
        {
          members: local.packet.access.members,
          policy: { credentials: "Always", factors: "Never" },
        },
      );
      const scripts = yield* request_project(
        client,
        {
          project: "Site",
          environment: "Local",
          agent: "Tests",
          thread: "Connect dev",
          variables: ["SESSION_KEY"],
          duration: 0,
          scripts: ["dev"],
        },
        [variable("SESSION_KEY", "a synthetic environment variable")],
      );
      const review = yield* lookup(
        client,
        connection,
        request_link("https://example.org", scripts),
      );
      const skip = yield* prepare(enabled, id, review, 0, now);
      const connect = yield* prepare(enabled, id, review, 0, now, true);
      expect((yield* accept(scripts, skip.box)).connect).toBe(false);
      expect((yield* accept(scripts, connect.box)).connect).toBe(true);
      expect(yield* Effect.flip(accept(pending, connect.box))).toHaveProperty("_tag", "Integrity");
      const { next, box } = yield* prepare(enabled, id, request, 60, now);
      const published = yield* sync(next, client);
      yield* client.decide(connection, pending.exchange.id, box);
      const received = yield* accept(pending, (yield* receive(client, pending))!);
      expect(received.connect).toBe(false);
      const license = yield* parse_license(encode_license(received.license!));
      const initial = yield* refresh_project(client, license, now);
      expect(initial.secrets.map((item) => item.value)).toEqual([
        "a synthetic environment variable",
      ]);
      expect((yield* client.status(connection)).usage[0]?.uses).toBe(1);
      const entry = published.vaults[0]!.vault.entries[0]!;
      const replaced = yield* edit(
        published,
        id,
        Change.Edit({
          id: entry.id,
          fields: fields("SESSION_KEY", variable("SESSION_KEY", "rotated for tests")),
        }),
        now + 1,
      );
      const added = yield* edit(
        replaced,
        id,
        Change.Add({ fields: [fields("UNRELATED", variable("UNRELATED", "must not be shared"))] }),
        now + 2,
      );
      const rotated = yield* sync(added, client);
      const latest = yield* refresh_project(client, license, now);
      expect(latest.secrets.map((value) => value.value)).toEqual(["rotated for tests"]);
      expect(latest.license.revision).toBeGreaterThan(initial.license.revision);
      rig.set_now(now + 3600001);
      expect(yield* Effect.flip(refresh_project(client, license, now))).toMatchObject({
        _tag: "Denied",
      });
      rig.set_now(now + 1000);
      const restricted = yield* edit(
        rotated,
        id,
        Change.Edit({
          id: entry.id,
          fields: { ...entry.fields, policy: { credentials: "Ask", factors: "Never" } },
        }),
        now + 3,
      );
      const paused = yield* sync(restricted, client);
      expect(yield* Effect.flip(refresh_project(client, license, now))).toMatchObject({
        _tag: "Denied",
      });
      const permitted = yield* edit(
        paused,
        id,
        Change.Edit({ id: entry.id, fields: entry.fields }),
        now + 4,
      );
      const restored = yield* sync(permitted, client);
      expect((yield* refresh_project(client, license, now)).secrets).toHaveLength(1);
      const revoked = yield* edit(
        restored,
        id,
        Change.Grants({ grants: [], action: "Revoke", subject: "Tests" }),
        now + 4,
      );
      yield* sync(revoked, client);
      expect(yield* Effect.flip(refresh_project(client, license, now))).toMatchObject({
        _tag: "Denied",
      });
      for (const value of [
        "only in approvals",
        "a synthetic environment variable",
        "rotated for tests",
        "must not be shared",
        license.key,
        pending.binding,
      ]) {
        expect(sent.join("")).not.toContain(value);
      }
    }),
  );
  await rig.db.close();
});
