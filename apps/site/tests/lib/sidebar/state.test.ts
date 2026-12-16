import { describe, expect, it } from "vitest";
import { SidebarState } from "../../../src/lib/sidebar/state.svelte.ts";

describe("SidebarState", () => {
  it("starts with desktop rail open and mobile drawer closed", () => {
    const state = new SidebarState();
    expect(state.open).toBe(true);
    expect(state.mobile_open).toBe(false);
  });

  it("manages desktop rail and mobile drawer state independently", () => {
    const state = new SidebarState();

    state.toggle();
    expect(state.open).toBe(false);
    expect(state.mobile_open).toBe(false);

    state.open_mobile();
    expect(state.mobile_open).toBe(true);
    expect(state.open).toBe(false);

    state.close_mobile();
    expect(state.mobile_open).toBe(false);
    expect(state.open).toBe(false);

    state.toggle_mobile();
    expect(state.mobile_open).toBe(true);

    state.set_mobile_open(false);
    expect(state.mobile_open).toBe(false);
  });
});
