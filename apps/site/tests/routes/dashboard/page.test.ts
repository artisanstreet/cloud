import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CoreApi, type MachineInfo, type RelayQuotaResp } from "@artisanstreet/core-client";
import { Deferred, Effect, Layer } from "effect";
import { flushSync, mount, unmount } from "svelte";
import { ClientRuntime } from "svelte-effect-runtime";
import { afterEach, describe, expect, it } from "vitest";
import DashboardPage from "../../../src/routes/dashboard/+page.svelte";

const workspace_root = resolve(import.meta.dirname, "../../../../..");
const palette_css = readFileSync(resolve(workspace_root, "packages/ui/src/styles/palette.css"), "utf8");
const tokens_css = readFileSync(resolve(workspace_root, "packages/ui/src/styles/tokens.css"), "utf8");
const dashboard_svelte = readFileSync(
  resolve(workspace_root, "apps/site/src/routes/dashboard/+page.svelte"),
  "utf8",
);

const parse_custom_properties = (block: string): Record<string, string> => {
  const vars: Record<string, string> = {};
  for (const match of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    vars[match[1]!] = match[2]!.trim();
  }
  return vars;
};

const extract_theme_tokens = () => {
  const palette = parse_custom_properties(palette_css);
  const dark_match = tokens_css.match(/:root\s*\{([\s\S]*?)\n\}/);
  const light_match = tokens_css.match(/:root\[data-theme="light"\][\s\S]*?\{([\s\S]*?)\n\}/);
  if (!dark_match || !light_match) {
    throw new Error("Could not parse :root and light-theme blocks from tokens.css");
  }
  const dark_raw = { ...palette, ...parse_custom_properties(dark_match[1]!) };
  const light_raw = { ...dark_raw, ...parse_custom_properties(light_match[1]!) };

  const resolve_var = (table: Record<string, string>, name: string, depth = 0): string => {
    if (depth > 10) throw new Error(`Cycle resolving CSS variable ${name}`);
    const value = table[name];
    if (!value) throw new Error(`Missing CSS variable ${name}`);
    const ref = value.match(/^var\((--[a-z0-9-]+)\)$/i);
    return ref ? resolve_var(table, ref[1]!, depth + 1) : value;
  };

  return {
    dark: (name: string) => resolve_var(dark_raw, name),
    light: (name: string) => resolve_var(light_raw, name),
  };
};

// Convert CSS oklch(L C H) to linear sRGB relative luminance per CSS Color 4 & WCAG 2.2.
const oklch_to_luminance = (oklch_str: string): number => {
  const match = oklch_str.match(/^oklch\(\s*([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s*\)$/i);
  if (!match) throw new Error(`Unsupported color syntax: ${oklch_str}`);
  const L = Number(match[1]);
  const C = Number(match[2]);
  const H_rad = (Number(match[3]) * Math.PI) / 180;
  const a = C * Math.cos(H_rad);
  const b = C * Math.sin(H_rad);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const r_lin = Math.min(1, Math.max(0, +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s));
  const g_lin = Math.min(1, Math.max(0, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s));
  const b_lin = Math.min(1, Math.max(0, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s));

  return 0.2126 * r_lin + 0.7152 * g_lin + 0.0722 * b_lin;
};

const contrast_ratio = (fg_oklch: string, bg_oklch: string): number => {
  const l1 = oklch_to_luminance(fg_oklch);
  const l2 = oklch_to_luminance(bg_oklch);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
};

const tick = async () => {
  await new Promise((resolve_fn) => setTimeout(resolve_fn, 0));
  flushSync();
};

const make_quota = (overrides: Partial<RelayQuotaResp> = {}): RelayQuotaResp =>
  ({
    plan: "pro",
    period: "2026-12",
    bytes_used: 512 * 1024 ** 2,
    bytes_limit: 2 * 1024 ** 3,
    bytes_remaining: 1536 * 1024 ** 2,
    resets_at: "2027-01-01T00:00:00Z",
    ...overrides,
  }) as RelayQuotaResp;

const make_machine = (overrides: Partial<MachineInfo> = {}): MachineInfo =>
  ({
    id: "mach_default",
    public_key: { kty: "OKP", crv: "Ed25519", x: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" },
    label: "Work MacBook",
    created_at: "2026-12-01T00:00:00Z",
    revoked_at: null,
    last_seen_at: "2026-12-16T00:00:00Z",
    ...overrides,
  }) as MachineInfo;

let current_api: Partial<CoreApi["Service"]> = {};

ClientRuntime.make(
  Layer.succeed(CoreApi, {
    relay_quota: Effect.suspend(() => current_api.relay_quota!),
    machines: Effect.suspend(() => current_api.machines!),
    revoke_machine: (machine_id: string) =>
      Effect.suspend(() => current_api.revoke_machine?.(machine_id) ?? Effect.void),
  } as unknown as CoreApi["Service"]),
);

const mounted: Array<Record<string, unknown>> = [];
const containers: Array<HTMLElement> = [];

const render_dashboard = (api: Partial<CoreApi["Service"]>) => {
  current_api = api;
  const target = document.createElement("div");
  document.body.appendChild(target);
  containers.push(target);
  const instance = mount(DashboardPage, { target });
  mounted.push(instance);
  flushSync();
  return target;
};

afterEach(async () => {
  for (const instance of mounted.splice(0)) {
    await unmount(instance);
  }
  for (const el of containers.splice(0)) {
    el.remove();
  }
});

describe("dashboard overview ARIA semantics", () => {
  it("announces the Loading state with role='status' and aria-live='polite'", async () => {
    const pending_quota = Effect.runSync(Deferred.make<RelayQuotaResp>());
    const pending_machines = Effect.runSync(Deferred.make<{ machines: ReadonlyArray<MachineInfo> }>());

    const container = render_dashboard({
      relay_quota: Deferred.await(pending_quota),
      machines: Deferred.await(pending_machines),
    });

    const status = container.querySelector('[role="status"]');
    expect(status).not.toBeNull();
    expect(status?.getAttribute("aria-live")).toBe("polite");
    expect(status?.textContent).toContain("Loading account infrastructure");
  });

  it("announces the Failed state with role='alert'", async () => {
    const container = render_dashboard({
      relay_quota: Effect.fail(new Error("network down") as never),
      machines: Effect.fail(new Error("network down") as never),
    });

    await tick();

    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain("Could not load relay quota and enrolled machines.");
    expect(alert?.querySelector("button")?.textContent?.trim()).toBe("Try again");
  });

  it("exposes accessible progressbar naming and unique Revoke button labels in Ready state", async () => {
    const container = render_dashboard({
      relay_quota: Effect.succeed(make_quota()),
      machines: Effect.succeed({
        machines: [
          make_machine({ id: "mach_1", label: "Work MacBook" }),
          make_machine({ id: "mach_2", label: "" }),
          make_machine({ id: "mach_3", label: "Old Desktop", revoked_at: "2026-12-10T00:00:00Z" as never }),
        ],
      }),
    });

    await tick();

    const progressbar = container.querySelector('[role="progressbar"]');
    expect(progressbar).not.toBeNull();
    const labelled_by = progressbar?.getAttribute("aria-labelledby");
    expect(labelled_by).toBe("relay-quota-heading");

    const heading = container.querySelector(`#${labelled_by}`);
    expect(heading?.tagName).toBe("H2");
    expect(heading?.textContent?.trim()).toBe("Artisan Datagram Relay");

    expect(progressbar?.getAttribute("aria-valuenow")).toBe("25");
    expect(progressbar?.getAttribute("aria-valuemin")).toBe("0");
    expect(progressbar?.getAttribute("aria-valuemax")).toBe("100");
    expect(progressbar?.getAttribute("aria-valuetext")).toBe("512.0 MB of 2.0 GB (25%)");

    const revoke_buttons = Array.from(container.querySelectorAll("button.danger-button"));
    expect(revoke_buttons).toHaveLength(2);
    expect(revoke_buttons.map((btn) => btn.getAttribute("aria-label"))).toEqual([
      "Revoke Work MacBook",
      "Revoke mach_2",
    ]);
    expect(revoke_buttons.every((btn) => btn.textContent?.trim() === "Revoke")).toBe(true);
  });

  it("renders a valid aria-valuetext when bytes_limit is zero or negative", async () => {
    const container = render_dashboard({
      relay_quota: Effect.succeed(make_quota({ bytes_used: -10, bytes_limit: 0, bytes_remaining: 0 })),
      machines: Effect.succeed({ machines: [] }),
    });

    await tick();

    const progressbar = container.querySelector('[role="progressbar"]');
    expect(progressbar?.getAttribute("aria-valuenow")).toBe("0");
    expect(progressbar?.getAttribute("aria-valuetext")).toBe("0 B of 0 B (0%)");
  });
});

describe("dashboard token contrast and stylesheet hygiene", () => {
  it("meets WCAG 2.2 AA contrast in both light and dark themes", () => {
    const themes = extract_theme_tokens();

    for (const [mode, get] of [
      ["light", themes.light],
      ["dark", themes.dark],
    ] as const) {
      // Text contrast >= 4.5:1 (WCAG 2.2 SC 1.4.3)
      for (const bg of ["--bg", "--surface", "--frame"] as const) {
        expect(contrast_ratio(get("--ink"), get(bg)), `${mode} --ink on ${bg}`).toBeGreaterThanOrEqual(4.5);
        expect(contrast_ratio(get("--ink-dim"), get(bg)), `${mode} --ink-dim on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }

      for (const bg of ["--bg", "--surface"] as const) {
        expect(contrast_ratio(get("--ok"), get(bg)), `${mode} --ok on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }

      // Non-text quota meter fill contrast >= 3:1 (WCAG 2.2 SC 1.4.11)
      expect(
        contrast_ratio(get("--accent"), get("--surface-2")),
        `${mode} --accent on --surface-2`,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it("removes undefined --ink-muted and hardcoded dark-only colors from dashboard/+page.svelte", () => {
    expect(dashboard_svelte).not.toContain("--ink-muted");
    expect(dashboard_svelte).not.toContain("rgba(255, 255, 255");
    expect(dashboard_svelte).not.toContain("#7ee787");
  });
});
