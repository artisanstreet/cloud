import { tick } from "svelte";

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

let handoff_counter = 0;

export function focus_element(target: Element | null | undefined): boolean {
  if (!(target instanceof HTMLElement) || !target.isConnected) return false;
  target.focus({ preventScroll: true });
  return document.activeElement === target;
}

export function first_focusable(root: ParentNode | null | undefined): HTMLElement | null {
  if (!root) return null;
  for (const element of root.querySelectorAll<HTMLElement>(FOCUSABLE)) {
    if (element.isConnected && !element.closest("[inert]")) return element;
  }
  return null;
}

export async function focus_after(resolve: () => Element | null | undefined): Promise<boolean> {
  await tick();
  return focus_element(resolve());
}

export async function focus_within(
  resolve: () => ParentNode | null | undefined,
  selectors?: string | readonly string[],
): Promise<boolean> {
  await tick();
  const root = resolve();
  if (!root) return false;
  const list =
    typeof selectors === "string"
      ? [selectors]
      : Array.isArray(selectors)
        ? selectors
        : [];
  for (const selector of list) {
    for (const match of root.querySelectorAll(selector)) {
      if (focus_element(match)) return true;
    }
  }
  const first = first_focusable(root);
  if (focus_element(first)) return true;
  const heading = root.querySelector<HTMLElement>('h2[tabindex="-1"], [tabindex="-1"]');
  if (focus_element(heading)) return true;
  if (root instanceof HTMLElement) return focus_element(root);
  return false;
}

export function focus_handoff(scope: () => ParentNode | null | undefined = () => document) {
  const id = `h${++handoff_counter}`;
  const token = (key: string) => `${id}:${key}`;
  const find = (attr: "data-handoff-trigger" | "data-handoff-target", key: string) => {
    const root = scope();
    if (!root) return null;
    const expected = token(key);
    for (const element of root.querySelectorAll(`[${attr}]`)) {
      if (element.getAttribute(attr) !== expected) continue;
      if (
        element instanceof HTMLElement &&
        (element.matches(FOCUSABLE) || element.hasAttribute("tabindex"))
      ) {
        return element;
      }
      return first_focusable(element) ?? element;
    }
    return null;
  };
  return {
    trigger: (key = "default") => token(key),
    target: (key = "default") => token(key),
    open: (key = "default") => focus_after(() => find("data-handoff-target", key)),
    cancel: (key = "default") => focus_after(() => find("data-handoff-trigger", key)),
  };
}
