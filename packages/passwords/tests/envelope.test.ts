import { Effect, Redacted } from "effect";
import { describe, expect, it } from "vitest";
import { create_identity, lock, recover, recovery_code, sign, unlock } from "../src/crypto.ts";
import {
  change_access,
  create_vault,
  describe_access,
  open_vault,
  revise,
} from "../src/envelope.ts";
import { change_vault, Change } from "../src/items.ts";
import { Login, fields } from "../src/model.ts";

const login = fields(
  "Mail account",
  Login.make({
    username: "local@example.org",
    password: "secret phrase",
    website: "https://example.org/",
    otp: null,
  }),
);

describe("encrypted vault revisions", () => {
  it(
    "keeps item contents and identity secrets out of storage and recovers through either independent key",
    () =>
      Effect.runPromise(
        Effect.gen(function* () {
          const user = yield* create_identity;
          const initial = yield* create_vault(user, "Household", 1);
          const edited = yield* change_vault(
            initial.vault,
            initial.packet.access,
            user.profile.id,
            2,
            Change.Add({ fields: [login] }),
          );
          const { packet } = yield* revise(user, initial.packet, edited);
          const gate = yield* lock(user, "first correct horse");
          const serialized = JSON.stringify({ gate, packet });
          for (const value of [
            "Household",
            "Mail account",
            "example.org",
            "secret phrase",
            "correct horse",
            recovery_code(user),
          ]) {
            expect(serialized).not.toContain(value);
          }
          expect(JSON.stringify(user)).not.toContain(
            String(Redacted.value(user.signing)[0]) +
              "," +
              String(Redacted.value(user.signing)[1]) +
              ",",
          );
          expect(yield* Effect.flip(unlock(gate, "incorrect passphrase"))).toMatchObject({
            _tag: "Invalid",
          });
          const code = recovery_code(user);
          const mistyped = code.slice(0, -1) + (code.endsWith("A") ? "B" : "A");
          expect(yield* Effect.flip(recover(mistyped))).toMatchObject({ _tag: "Invalid" });
          for (const restored of [
            yield* recover(code),
            yield* unlock(gate, "first correct horse"),
          ]) {
            const opened = yield* open_vault(restored, JSON.parse(JSON.stringify(packet)));
            expect(opened.vault).toEqual(edited);
          }
        }),
      ),
    30000,
  );

  it("allows editor writes, rejects escalation, and rekeys after removing a reader", () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const owner = yield* create_identity;
        const editor = yield* create_identity;
        const viewer = yield* create_identity;
        const first = yield* create_vault(owner, "Work", 1);
        const acl = first.packet.access;
        const shared = yield* change_access(owner, first.packet, first.vault, {
          policy: acl.policy,
          members: [
            ...acl.members,
            { role: "Editor", profile: editor.profile },
            { role: "Viewer", profile: viewer.profile },
          ],
        });
        const read = yield* open_vault(viewer, shared.packet);
        expect(yield* Effect.flip(revise(viewer, shared.packet, read.vault))).toMatchObject({
          _tag: "Denied",
        });
        expect(
          yield* Effect.flip(change_access(editor, shared.packet, read.vault, acl)),
        ).toMatchObject({ _tag: "Denied" });
        const tamper = {
          ...shared.packet.access,
          policy: { credentials: "Always" as const, factors: "Always" as const },
        };
        const forged = yield* sign(editor, "access", describe_access(tamper));
        expect(
          yield* Effect.flip(
            open_vault(viewer, { ...shared.packet, access: tamper, certificate: forged }),
          ),
        ).toMatchObject({ _tag: "Integrity" });
        const update = yield* revise(editor, shared.packet, { ...read.vault, name: "Changed" });
        expect((yield* open_vault(owner, update.packet, shared.packet)).vault.name).toBe("Changed");
        const removed = yield* change_access(owner, update.packet, update.vault, acl);
        expect(yield* Effect.flip(open_vault(editor, removed.packet))).toMatchObject({
          _tag: "Denied",
        });
        expect(yield* Effect.flip(open_vault(viewer, removed.packet))).toMatchObject({
          _tag: "Denied",
        });
        expect(yield* Effect.flip(open_vault(owner, shared.packet, removed.packet))).toMatchObject({
          _tag: "Integrity",
        });
        const forged_key = { ...removed.packet, keys: [shared.packet.keys[1]] };
        expect(yield* Effect.flip(open_vault(owner, forged_key))).toMatchObject({
          _tag: "Integrity",
        });
      }),
    ));

  it("rejects same-version forks, unrelated vaults and modified ciphertext", () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const owner = yield* create_identity;
        const start = yield* create_vault(owner, "Personal", 1);
        const first = yield* revise(owner, start.packet, start.vault);
        const second = yield* revise(owner, start.packet, start.vault);
        const other = yield* create_vault(owner, "Work", 1);
        for (const packet of [
          second.packet,
          other.packet,
          { ...first.packet, ciphertext: second.packet.ciphertext },
        ]) {
          expect(yield* Effect.flip(open_vault(owner, packet, first.packet))).toMatchObject({
            _tag: "Integrity",
          });
        }
      }),
    ));
});
