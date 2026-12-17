import { Effect, Schema } from "effect";
import { Crypto, decode, denied } from "@artisanstreet/passwords";
import type { SuggestionSettings } from "../../../../site/src/lib/passwords/platform.ts";
import { storage } from "../session.ts";
import { Settings } from "./protocol.ts";
import { all, mute_prefix, revision } from "./pending.ts";
import { hide } from "./notice.ts";

export const setting_prefix = "suggestions/settings/";
export const hosts = ["https://*/*"];
const service = { origins: ["https://api.artisan.st/*"] };
const connected = storage(() => chrome.permissions.contains(service));
export const restore_access = Effect.gen(function* () {
  if (!(yield* storage(() => chrome.permissions.request(service))))
    return yield* denied("Chrome needs access to api.artisan.st for sync.");
});
export const allowed = storage(() => chrome.permissions.contains({ origins: hosts }));
export const notifications = storage(() =>
  chrome.permissions.contains({ permissions: ["notifications"] }),
);
const defaults: Settings = { enabled: false, notify: false, excluded: [], vault: null };

export const preferences = (user: Crypto.Identity) =>
  Effect.gen(function* () {
    const key = setting_prefix + user.profile.id;
    const value = (yield* storage(() => chrome.storage.local.get(key)))[key];
    const sync_access = yield* connected;
    if (typeof value !== "string") return { ...defaults, offered: false, sync_access };
    const contents = yield* Crypto.open_private(user, key, value);
    const settings = yield* decode(
      Schema.fromJsonString(Settings),
      contents,
      "Check the password saving settings.",
    );
    const enabled = settings.enabled && (yield* allowed);
    const notify = enabled && settings.notify && (yield* notifications);
    return { ...settings, enabled, notify, offered: true, sync_access };
  });

export const write_settings = (user: Crypto.Identity, settings: Settings) =>
  Effect.gen(function* () {
    const key = setting_prefix + user.profile.id;
    const { enabled, notify, excluded, vault } = settings;
    const sealed = yield* Crypto.seal_private(
      user,
      key,
      JSON.stringify({ enabled, notify, excluded, vault }),
    );
    yield* storage(() => chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" }));
    yield* storage(() => chrome.storage.local.set({ [key]: sealed }));
  });

const release = (enabled: boolean, notify: boolean, sync_access: boolean) =>
  Effect.gen(function* () {
    if (!notify && (yield* notifications)) {
      for (const attempt of yield* all) if (attempt.stage === "offer") yield* hide(attempt.id);
      yield* storage(() => chrome.permissions.remove({ permissions: ["notifications"] }));
    }
    if (!enabled && (yield* allowed)) {
      yield* storage(() => chrome.permissions.remove({ origins: hosts }));
      if (sync_access && !(yield* connected)) yield* restore_access;
    }
  });

export const clear_device = Effect.gen(function* () {
  const settings = (yield* storage(() => chrome.storage.local.getKeys())).filter((key) =>
    key.startsWith(setting_prefix),
  );
  const muted = (yield* storage(() => chrome.storage.session.getKeys())).filter((key) =>
    key.startsWith(mute_prefix),
  );
  yield* storage(() => chrome.storage.local.remove(settings));
  yield* storage(() => chrome.storage.session.remove([...muted, revision]));
  yield* release(false, false, yield* connected).pipe(Effect.ignore);
});

export const configure = (user: Crypto.Identity, next: SuggestionSettings) =>
  Effect.gen(function* () {
    if (next.enabled) {
      const granted = yield* storage(() =>
        chrome.permissions.request({
          origins: hosts,
          permissions: next.notify ? ["notifications"] : [],
        }),
      );
      if (!granted) {
        if (!next.offered) yield* write_settings(user, defaults);
        return yield* denied("Chrome didn’t grant access. You can try again in Settings.");
      }
    }
    yield* write_settings(user, next);
    yield* release(next.enabled, next.notify, next.sync_access);
    return yield* preferences(user);
  });
