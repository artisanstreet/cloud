import { Effect } from "effect";
import { expect, it } from "vitest";
import {
  Change,
  Crypto,
  Login,
  change_access,
  fields,
  new_entry,
  open_vault,
} from "@artisanstreet/passwords";
import {
  add_vault,
  edit,
  initial_session,
  replace_vault,
  restore,
  snapshot,
} from "@artisanstreet/passwords/session";
import { proposal, same_target, website } from "../../../src/chrome/suggestions/proposal.ts";

const site = "https://mail.example.test";
const credentials = { username: "avery@example.net", password: "old password" };
const changed = { ...credentials, password: "new password" };
const entry = fields(
  "Inbox",
  Login.make({
    ...credentials,
    website: site + "/sign-in",
    otp: { seed: "JBSWY3DPEHPK3PXP", period: 30, digits: 6, algorithm: "SHA1" },
  }),
  "Keep this note",
  ["work"],
);
const vault = Effect.gen(function* () {
  const user = yield* Crypto.create_identity;
  const lock = yield* Crypto.lock(user, "test vault passphrase");
  const initial = initial_session(user, lock);
  const item = yield* new_entry({ ...entry, policy: { credentials: "Never", factors: "Ask" } }, 1);
  const session = yield* add_vault(initial, "Personal", 2, [item]);
  return { session, item, local: session.vaults[0]! };
});

it("compares accounts on an exact HTTPS origin, ignoring unchanged and ambiguous matches", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { session, local } = yield* vault;
      expect(proposal(session, null, site, credentials)).toBeNull();
      expect(
        proposal(session, null, site, { ...changed, username: changed.username.toUpperCase() }),
      ).toBeNull();
      expect(proposal(session, null, site, { ...changed, username: "" })).toBeNull();
      expect(proposal(session, null, site, { ...changed, previous: "unrecognized" })).toBeNull();
      expect(
        proposal(session, null, "https://other.example.test", credentials)?.target.entry,
      ).toBeNull();
      expect(proposal(session, null, site + ":4000", credentials)?.target.entry).toBeNull();
      const duplicate = yield* edit(
        session,
        local.packet.access.vault,
        Change.Add({ fields: [entry] }),
        3,
      );
      expect(proposal(duplicate, null, site, changed)).toBeNull();
      const generated = fields(
        "Generated",
        Login.make({ website: site, username: "", password: changed.password, otp: null }),
      );
      const saved = yield* edit(
        session,
        local.packet.access.vault,
        Change.Add({ fields: [generated] }),
        4,
      );
      expect(
        proposal(saved, null, site, { username: "other", password: changed.password }),
      ).toBeNull();
      expect(proposal(saved, null, site, changed)).toBeNull();
    }),
  ));

it("changes only the password, preserves the old version and invalidates stale approvals", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { session, item, local } = yield* vault;
      const match = proposal(session, null, site, {
        ...changed,
        username: "",
        previous: credentials.password,
      })!;
      expect(match.target.entry).toBe(item.id);
      expect(match.username).toBe(credentials.username);
      const saved = yield* edit(session, match.target.vault, match.change, 3);
      const serialized = yield* snapshot(saved);
      expect(JSON.stringify(serialized)).not.toContain(changed.password);
      const reopened = yield* restore(session.user, serialized);
      const edited = reopened.vaults[0]!.vault.entries[0]!;
      expect(edited.fields).toEqual({
        ...item.fields,
        content: { ...item.fields.content, password: changed.password },
      });
      expect(edited.history[0]?.fields).toEqual(item.fields);
      expect(proposal(reopened, null, site, changed)).toBeNull();
      const renamed = yield* edit(
        session,
        local.packet.access.vault,
        Change.Rename({ name: "Home" }),
        4,
      );
      expect(same_target(match.target, proposal(renamed, null, site, changed)!.target)).toBe(false);
    }),
  ));

it("saves new accounts only to the chosen private vault and stays silent after saving", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { session, local } = yield* vault;
      const added = yield* add_vault(session, "Travel", 3);
      const chosen = added.vaults[1]!.packet.access.vault;
      const account = { ...changed, username: "another@example.org" };
      expect(proposal(session, chosen, site, account)).toBeNull();
      expect(proposal(added, null, site, account)?.target.vault).toBe(local.packet.access.vault);
      const match = proposal(added, chosen, site, account)!;
      const saved = yield* edit(added, match.target.vault, match.change, 4);
      expect(saved.vaults[1]!.vault.entries[0]?.fields.content).toMatchObject({
        website: site,
        ...account,
      });
      expect(proposal(saved, null, site, account)).toBeNull();
      expect(proposal(saved, chosen, site, changed)?.target.vault).toBe(local.packet.access.vault);
    }),
  ));

it("requires review of shared updates, skips read-only or untrusted entries and never creates shared items", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { session, local } = yield* vault;
      const editor = yield* Crypto.create_identity;
      const viewer = yield* Crypto.create_identity;
      const access = local.packet.access;
      const shared = yield* change_access(session.user, local.packet, local.vault, {
        policy: access.policy,
        members: [
          ...access.members,
          { role: "Editor", profile: editor.profile },
          { role: "Viewer", profile: viewer.profile },
        ],
      });
      const owner_session = replace_vault(session, { ...shared, base: null });
      expect(proposal(owner_session, null, site, changed)?.shared).toBe(true);
      expect(proposal(owner_session, null, site, { ...credentials, username: "new" })).toBeNull();
      for (const user of [editor, viewer]) {
        const opened = yield* open_vault(user, shared.packet);
        const invited = { ...session, user, vaults: [{ ...opened, base: null }] };
        expect(proposal(invited, null, site, changed)).toBeNull();
        const accepted = {
          ...invited,
          preferences: {
            ...invited.preferences,
            accepted: [{ id: access.vault, owner: session.user.profile.id }],
          },
        };
        expect(!!proposal(accepted, null, site, changed)?.shared).toBe(user === editor);
      }
    }),
  ));

it("normalizes origins and rejects privileged or insecure locations", () => {
  expect(website("https://MAIL.example.test:443/session?ref=x#account")).toBe(site);
  for (const value of [
    "https://api.artisan.st/",
    "https://artisan.st./",
    "https://me@site.test",
    "http://localhost:4000",
    "about:blank",
    "chrome://settings/",
  ]) {
    expect(website(value)).toBeNull();
  }
});
