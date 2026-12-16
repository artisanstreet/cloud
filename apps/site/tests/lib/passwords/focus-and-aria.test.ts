import { Effect } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { Desk } from "../../../src/lib/passwords/desk.svelte.ts";
import {
  first_focusable,
  focus_after,
  focus_element,
  focus_handoff,
  focus_within,
} from "../../../src/lib/passwords/focus.svelte.ts";
import { Page } from "../../../src/lib/passwords/navigation.ts";
import type { Platform } from "../../../src/lib/passwords/platform.ts";

afterEach(() => {
  document.body.innerHTML = "";
});

function make_platform(overrides: Partial<Platform> = {}): Platform {
  return {
    api: {} as Platform["api"],
    site: "https://artisan.st",
    clear_request: () => {},
    label: "Chrome",
    account: true,
    link: () => Effect.void,
    ...overrides,
  };
}

describe("focus.svelte.ts helpers", () => {
  it("focuses connected elements with preventScroll and ignores null/disconnected nodes", () => {
    const button = document.createElement("button");
    document.body.appendChild(button);

    expect(focus_element(null)).toBe(false);
    expect(focus_element(undefined)).toBe(false);
    expect(focus_element(document.createElement("button"))).toBe(false);
    expect(focus_element(button)).toBe(true);
    expect(document.activeElement).toBe(button);
  });

  it("finds the first enabled, non-inert focusable control", () => {
    const container = document.createElement("div");
    container.innerHTML = `
      <div inert><button id="inert-btn">Inert</button></div>
      <button id="disabled-btn" disabled>Disabled</button>
      <input id="hidden-input" type="hidden" />
      <button id="active-btn">Active</button>
      <a id="link" href="#x">Link</a>
    `;
    document.body.appendChild(container);

    expect(first_focusable(container)?.id).toBe("active-btn");
    expect(first_focusable(null)).toBeNull();
  });

  it("transfers focus after tick via focus_after and focus_within", async () => {
    const container = document.createElement("section");
    container.innerHTML = `
      <h2 id="section-title" tabindex="-1">Section</h2>
      <input id="search" type="search" />
      <button id="close" aria-label="Close navigation">Close</button>
    `;
    document.body.appendChild(container);

    expect(await focus_after(() => container.querySelector("#search"))).toBe(true);
    expect(document.activeElement?.id).toBe("search");

    expect(
      await focus_within(() => container, [
        'button[aria-label="Close navigation"]',
        "input[type=search]",
      ]),
    ).toBe(true);
    expect(document.activeElement?.id).toBe("close");

    // Falls back to heading with tabindex="-1" when no interactive control exists
    const heading_only = document.createElement("section");
    heading_only.innerHTML = `<h2 id="only-heading" tabindex="-1">Unlock with your phone</h2>`;
    document.body.appendChild(heading_only);

    expect(await focus_within(() => heading_only)).toBe(true);
    expect(document.activeElement?.id).toBe("only-heading");
  });

  it("hands off focus between trigger and target per handoff instance and key", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const first = focus_handoff(() => container);
    const second = focus_handoff(() => container);

    const trigger1 = document.createElement("button");
    trigger1.setAttribute("data-handoff-trigger", first.trigger("a"));
    const target1 = document.createElement("button");
    target1.setAttribute("data-handoff-target", first.target("a"));

    const trigger2 = document.createElement("div");
    trigger2.setAttribute("data-handoff-trigger", second.trigger("a"));
    const nested_btn = document.createElement("button");
    trigger2.appendChild(nested_btn);
    const target2 = document.createElement("input");
    target2.setAttribute("data-handoff-target", second.target("a"));

    container.append(trigger1, target1, trigger2, target2);

    expect(await first.open("a")).toBe(true);
    expect(document.activeElement).toBe(target1);

    expect(await second.open("a")).toBe(true);
    expect(document.activeElement).toBe(target2);

    expect(await second.cancel("a")).toBe(true);
    expect(document.activeElement).toBe(nested_btn);

    expect(await first.cancel("a")).toBe(true);
    expect(document.activeElement).toBe(trigger1);
  });
});

describe("Desk.go() focus recovery", () => {
  it("focuses .frame .content when navigating from document.body, .rail, or without :focus-visible", async () => {
    const root = document.createElement("div");
    root.className = "passwords";
    root.innerHTML = `
      <div class="rail"><button id="rail-nav" type="button">Settings</button></div>
      <div class="frame">
        <div class="content" tabindex="-1" role="region" aria-label="Settings"></div>
      </div>
    `;
    document.body.appendChild(root);

    const rail_nav = root.querySelector<HTMLButtonElement>("#rail-nav")!;
    const content = root.querySelector<HTMLElement>(".frame .content")!;
    const desk = new Desk(make_platform());

    // From .rail with menu open
    desk.menu = true;
    rail_nav.focus();
    desk.go(Page.Section({ name: "Settings" }));
    await Promise.resolve();
    await Promise.resolve();
    expect(desk.menu).toBe(false);
    expect(document.activeElement).toBe(content);

    // From document.body (focus dropped)
    document.body.focus();
    desk.go(Page.List());
    await Promise.resolve();
    await Promise.resolve();
    expect(document.activeElement).toBe(content);
  });
});
