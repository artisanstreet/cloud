import { Effect } from "effect";
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Crypto, Change } from "@artisanstreet/passwords";
import { add_vault, edit, initial_session, type Session } from "@artisanstreet/passwords/session";
import { Desk } from "../../../src/lib/passwords/desk.svelte.ts";
import type { Device, Platform } from "../../../src/lib/passwords/platform.ts";
import Announcer from "../../../src/lib/passwords/ui/announcer.svelte";
import Library from "../../../src/lib/passwords/library.svelte";
import Autofill from "../../../src/lib/passwords/autofill.svelte";

const create_platform = (): Platform => ({
  api: {} as Platform["api"],
  site: "https://artisan.st",
  clear_request: () => {},
  label: "Browser",
  account: false,
  link: () => Effect.void,
});

const flush_frames = async () => {
  await vi.advanceTimersByTimeAsync(16);
  flushSync();
  await vi.advanceTimersByTimeAsync(16);
  flushSync();
};

describe("Desk live-region announcement channels", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("increments monotonic polite IDs on repeated identical notices and preserves channel after 3.5s banner expiry", () => {
    const desk = new Desk(create_platform());
    expect(desk.polite).toEqual({ id: 0, text: "" });
    expect(desk.assertive).toEqual({ id: 0, text: "" });

    desk.notify("Copied");
    const first = desk.polite;
    expect(first).toEqual({ id: 1, text: "Copied" });
    expect(desk.message).toBe("Copied");

    vi.advanceTimersByTime(3500);
    desk.tick();
    expect(desk.message).toBe("");
    expect(desk.polite).toEqual(first);

    desk.notify("Copied");
    expect(desk.polite).toEqual({ id: 2, text: "Copied" });
  });

  it("routes non-empty error assignments to assertive channel and ignores clears", () => {
    const desk = new Desk(create_platform());

    desk.error = "Wrong passphrase.";
    expect(desk.assertive).toEqual({ id: 1, text: "Wrong passphrase." });

    desk.error = "";
    expect(desk.assertive).toEqual({ id: 1, text: "Wrong passphrase." });

    desk.error = "Wrong passphrase.";
    expect(desk.assertive).toEqual({ id: 2, text: "Wrong passphrase." });
  });

  it("announces standalone conflict fallback without double-announcing when paired with desk.error", async () => {
    const desk = new Desk(create_platform());

    desk.conflict = true;
    await Promise.resolve();
    expect(desk.assertive).toEqual({
      id: 1,
      text: "Review the edits from the other device.",
    });

    desk.conflict = false;
    desk.conflict = true;
    desk.error = "This vault changed during sync. Sync again.";
    await Promise.resolve();
    expect(desk.assertive).toEqual({
      id: 2,
      text: "This vault changed during sync. Sync again.",
    });
  });
});

describe("Announcer component", () => {
  let target: HTMLDivElement;

  beforeEach(() => {
    vi.useFakeTimers();
    target = document.createElement("div");
    document.body.appendChild(target);
  });

  afterEach(() => {
    target.remove();
    vi.useRealTimers();
  });

  it("mounts empty visually hidden polite and assertive live regions and keeps them mounted across notices", async () => {
    const desk = new Desk(create_platform());
    const instance = mount(Announcer, { target, props: { desk } });
    flushSync();

    const status = target.querySelector('[role="status"]');
    const alert = target.querySelector('[role="alert"]');
    expect(status).not.toBeNull();
    expect(alert).not.toBeNull();
    expect(status?.classList.contains("visually-hidden")).toBe(true);
    expect(alert?.classList.contains("visually-hidden")).toBe(true);
    expect(status?.getAttribute("aria-live")).toBe("polite");
    expect(status?.getAttribute("aria-atomic")).toBe("true");
    expect(alert?.getAttribute("aria-live")).toBe("assertive");
    expect(alert?.getAttribute("aria-atomic")).toBe("true");
    expect(status?.textContent).toBe("");
    expect(alert?.textContent).toBe("");

    desk.notify("Copied");
    flushSync();
    expect(status?.textContent).toBe("Copied");

    // Visual banner expires after 3.5s, live region node stays mounted
    vi.advanceTimersByTime(3500);
    desk.tick();
    flushSync();
    expect(target.querySelector('[role="status"]')).toBe(status);

    // Second identical "Copied" clears first, then re-inserts on next frames
    desk.notify("Copied");
    flushSync();
    expect(status?.textContent).toBe("");
    await flush_frames();
    expect(status?.textContent).toBe("Copied");
    expect(target.querySelector('[role="status"]')).toBe(status);

    // Assertive error announces in the persistent alert region
    desk.error = "Unable to sync.";
    flushSync();
    expect(alert?.textContent).toBe("Unable to sync.");
    expect(target.querySelector('[role="alert"]')).toBe(alert);

    unmount(instance);
  });

  it("announces startup errors present before mount without losing the initial empty render", async () => {
    const desk = new Desk(create_platform());
    desk.error = "Storage unavailable.";

    const instance = mount(Announcer, { target, props: { desk } });
    flushSync();

    const alert = target.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe("");

    await flush_frames();
    expect(alert?.textContent).toBe("Storage unavailable.");

    unmount(instance);
  });
});

describe("Library debounced search and Autofill certificate warning", () => {
  let target: HTMLDivElement;

  beforeEach(() => {
    vi.useFakeTimers();
    target = document.createElement("div");
    document.body.appendChild(target);
  });

  afterEach(() => {
    target.remove();
    vi.useRealTimers();
  });

  it("announces debounced search result counts and empty-state outcomes in Library", async () => {
    const user = await Effect.runPromise(Crypto.create_identity);
    const lock = await Effect.runPromise(Crypto.lock(user, "correct horse battery staple"));
    let session: Session = await Effect.runPromise(
      add_vault(initial_session(user, lock, null), "Personal", Date.now()),
    );
    const vault_id = session.vaults[0]!.packet.access.vault;
    session = await Effect.runPromise(
      edit(
        session,
        vault_id,
        Change.Add({
          fields: [
            {
              title: "GitHub",
              notes: "",
              tags: [],
              policy: null,
              attachments: [],
              content: {
                _tag: "Login",
                website: "https://github.com",
                username: "octocat",
                password: "secret",
                otp: null,
              },
            },
            {
              title: "GitLab",
              notes: "",
              tags: [],
              policy: null,
              attachments: [],
              content: {
                _tag: "Login",
                website: "https://gitlab.com",
                username: "tanuki",
                password: "secret",
                otp: null,
              },
            },
          ],
        }),
        Date.now(),
      ),
    );

    const desk = new Desk(create_platform());
    desk.current = session;
    const local = desk.vault!;

    const instance = mount(Library, { target, props: { desk, local } });
    flushSync();

    // Initial empty query should not announce
    await vi.advanceTimersByTimeAsync(500);
    expect(desk.polite.id).toBe(0);

    // Rapid typing debounces
    desk.query = "g";
    flushSync();
    await vi.advanceTimersByTimeAsync(200);
    expect(desk.polite.id).toBe(0);

    desk.query = "git";
    flushSync();
    await vi.advanceTimersByTimeAsync(349);
    expect(desk.polite.id).toBe(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(desk.polite.text).toBe("2 matching items");

    // Narrow to 1 match
    desk.query = "github";
    flushSync();
    await vi.advanceTimersByTimeAsync(350);
    expect(desk.polite.text).toBe("1 matching item");

    // Narrow to 0 matches
    desk.query = "zzzzzz";
    flushSync();
    await vi.advanceTimersByTimeAsync(350);
    expect(desk.polite.text).toBe("No matching items");

    // Clearing search cancels pending announcement
    const last_id = desk.polite.id;
    desk.query = "git";
    flushSync();
    await vi.advanceTimersByTimeAsync(100);
    desk.query = "";
    flushSync();
    await vi.advanceTimersByTimeAsync(500);
    expect(desk.polite.id).toBe(last_id);

    unmount(instance);
  });

  it("announces signing certificate mismatch warnings assertively in Autofill without duplicate role=alert", async () => {
    const user = await Effect.runPromise(Crypto.create_identity);
    const lock = await Effect.runPromise(Crypto.lock(user, "correct horse battery staple"));
    const base = await Effect.runPromise(
      add_vault(initial_session(user, lock, null), "Personal", Date.now()),
    );
    const session = {
      ...base,
      preferences: {
        ...base.preferences,
        applications: [
          {
            package: "com.example.bank",
            certificate: "OLD-CERT",
            vault: base.vaults[0]!.packet.access.vault,
            entry: "entry-1",
          },
        ],
      },
    };

    const desk = new Desk(create_platform());
    desk.current = session;
    const device = {
      cancel: Effect.void,
      fill: () => Effect.void,
    } as unknown as Device;
    const application = {
      name: "Example Bank",
      package: "com.example.bank",
      certificate: "NEW-CERT",
      action: "login" as const,
    };

    const instance = mount(Autofill, {
      target,
      props: { desk, session, device, application },
    });
    flushSync();

    expect(desk.assertive.text).toBe(
      "The app’s signing certificate changed. Review the app and remove its previous association in Passwords settings before continuing.",
    );
    expect(target.querySelectorAll('[role="alert"]').length).toBe(0);

    unmount(instance);
  });
});
