import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import FeedbackLabel from "../../../src/lib/auth/feedback/feedback.svelte";
import Heading from "../../../src/lib/auth/shell/heading.svelte";
import { Feedback } from "../../../src/lib/auth/sign-in/view.ts";

let target: HTMLDivElement | undefined;
let mounted: Record<string, unknown> | undefined;

const setup_target = () => {
  target = document.createElement("div");
  document.body.appendChild(target);
  return target;
};

const mock_reduced_motion = (matches: boolean) => {
  vi.spyOn(window, "matchMedia").mockReturnValue({
    matches,
    media: "(prefers-reduced-motion: reduce)",
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
};

afterEach(() => {
  if (mounted) {
    unmount(mounted);
    mounted = undefined;
  }
  target?.remove();
  target = undefined;
  vi.restoreAllMocks();
});

describe("Heading primitive", () => {
  it("renders a visually hidden h1 when visually_hidden is true", () => {
    const root = setup_target();
    mounted = mount(Heading, {
      target: root,
      props: { title: "Sign in to Artisan", visually_hidden: true },
    });

    const heading_wrap = root.querySelector(".heading");
    const h1 = root.querySelector("h1");
    expect(heading_wrap?.classList.contains("visually-hidden")).toBe(true);
    expect(h1?.textContent).toBe("Sign in to Artisan");
    expect(h1?.getAttribute("tabindex")).toBeNull();
  });

  it("supports programmatic focus via focusable", () => {
    const root = setup_target();
    mounted = mount(Heading, {
      target: root,
      props: { title: "Two-step verification", focusable: true },
    });

    const heading_wrap = root.querySelector(".heading");
    const h1 = root.querySelector("h1");
    expect(heading_wrap?.classList.contains("visually-hidden")).toBe(false);
    expect(h1?.getAttribute("tabindex")).toBe("-1");
  });
});

describe("FeedbackLabel primitive", () => {
  it("clears the live #id node immediately on Feedback.None while preserving the visual clone until transitionend", () => {
    mock_reduced_motion(false);
    const root = setup_target();
    const state = $state<{ feedback: Feedback }>({
      feedback: Feedback.Error({ message: "Enter a valid email address." }),
    });

    mounted = mount(FeedbackLabel, {
      target: root,
      props: {
        get feedback() {
          return state.feedback;
        },
        id: "signin-feedback",
      },
    });
    flushSync();

    const live = root.querySelector("#signin-feedback");
    const visual = root.querySelector(".visual");
    const container = root.querySelector(".feedback");

    expect(live?.textContent).toBe("Enter a valid email address.");
    expect(live?.getAttribute("role")).toBe("alert");
    expect(visual?.getAttribute("aria-hidden")).toBe("true");
    expect(visual?.textContent).toBe("Enter a valid email address.");
    expect(container?.getAttribute("data-tone")).toBe("error");

    // Clear the error: live accessible node must empty immediately while visual clone remains for collapse animation.
    state.feedback = Feedback.None();
    flushSync();

    expect(live?.textContent).toBe("");
    expect(live?.getAttribute("role")).toBe("status");
    expect(container?.getAttribute("data-tone")).toBe("none");
    expect(visual?.textContent).toBe("Enter a valid email address.");

    // Non-matching property transitionend should not clear the visual clone.
    const opacity_event = new Event("transitionend", { bubbles: true });
    Object.defineProperty(opacity_event, "propertyName", { value: "opacity" });
    visual?.dispatchEvent(opacity_event);
    flushSync();
    expect(visual?.textContent).toBe("Enter a valid email address.");

    // Grid collapse transitionend clears the visual clone.
    const collapse_event = new Event("transitionend", { bubbles: true });
    Object.defineProperty(collapse_event, "propertyName", { value: "grid-template-rows" });
    container?.dispatchEvent(collapse_event);
    flushSync();
    expect(visual?.textContent).toBe("");
  });

  it("clears the visual clone immediately when prefers-reduced-motion: reduce is active", () => {
    mock_reduced_motion(true);
    const root = setup_target();
    const state = $state<{ feedback: Feedback }>({
      feedback: Feedback.Error({ message: "That code didn't match." }),
    });

    mounted = mount(FeedbackLabel, {
      target: root,
      props: {
        get feedback() {
          return state.feedback;
        },
        id: "signin-code-feedback",
      },
    });
    flushSync();

    const live = root.querySelector("#signin-code-feedback");
    const visual = root.querySelector(".visual");
    expect(live?.textContent).toBe("That code didn't match.");
    expect(visual?.textContent).toBe("That code didn't match.");

    state.feedback = Feedback.None();
    flushSync();

    expect(live?.textContent).toBe("");
    expect(visual?.textContent).toBe("");
  });
});
