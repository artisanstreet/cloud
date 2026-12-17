import { Effect, Schema } from "effect";
import { denied } from "@artisanstreet/passwords";
import type { Suggestions } from "../../../../site/src/lib/passwords/platform.ts";
import { active } from "../browser.ts";
import { storage } from "../session.ts";
import {
  configure,
  preferences,
  setting_prefix,
  restore_access,
  clear_device,
} from "./preferences.ts";
import { find, prefix, revision } from "./pending.ts";
import { private_vaults } from "./proposal.ts";
import { match_offer } from "./decision.ts";
import { hide } from "./notice.ts";
import { Decision } from "./protocol.ts";

export const suggestions: Suggestions = {
  settings: preferences,
  configure,
  clear_device,
  restore_access,
  private_vaults: (session) =>
    private_vaults(session).map(({ packet, vault }) => ({
      id: packet.access.vault,
      name: vault.name,
    })),
  review: (session) =>
    Effect.gen(function* () {
      const tab = yield* active;
      if (!tab?.origin) return null;
      const record = yield* find(tab.id);
      if (!record || record.stage !== "offer" || record.origin !== tab.origin) return null;
      const match = yield* match_offer(record, session);
      yield* hide(record.id);
      return {
        id: record.id,
        origin: record.origin,
        username: match.username,
        vault: match.name,
        update: !!match.target.entry,
        shared: match.shared,
        expires: record.expires,
      };
    }).pipe(Effect.orElseSucceed(() => null)),
  decide: (attempt, action) =>
    Effect.gen(function* () {
      const result: unknown = yield* storage(() =>
        chrome.runtime.sendMessage(Decision.make({ attempt, action })),
      );
      if (!Schema.is(Schema.String)(result))
        return yield* denied("This suggestion changed or expired. Check your saved logins.");
      return result;
    }),
  open_settings: Effect.asVoid(
    storage(() => chrome.tabs.create({ url: "chrome://password-manager/settings" })),
  ),
  observe: (refresh) => {
    const watch = (changes: Record<string, chrome.storage.StorageChange>) => {
      const keys = Object.keys(changes);
      if (
        keys.some(
          (key) => key.startsWith(setting_prefix) || key.startsWith(prefix) || key === revision,
        )
      )
        refresh(keys.includes(revision));
    };
    chrome.storage.onChanged.addListener(watch);
    const grants = () => refresh(false);
    chrome.permissions.onAdded.addListener(grants);
    chrome.permissions.onRemoved.addListener(grants);
    return () => {
      chrome.storage.onChanged.removeListener(watch);
      chrome.permissions.onAdded.removeListener(grants);
      chrome.permissions.onRemoved.removeListener(grants);
    };
  },
};
