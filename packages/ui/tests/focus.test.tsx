import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import Color from "colorjs.io";
import { describe, expect, it } from "vitest";
import { TextField } from "../src/text-field.tsx";

const styles_dir = resolve(import.meta.dirname, "../src/styles");
const palette_css = readFileSync(resolve(styles_dir, "palette.css"), "utf8");
const tokens_css = readFileSync(resolve(styles_dir, "tokens.css"), "utf8");
const focus_css = readFileSync(resolve(styles_dir, "focus.css"), "utf8");
const controls_ts = readFileSync(resolve(styles_dir, "controls.ts"), "utf8");

function parse_vars(css: string): Map<string, string> {
  const vars = new Map<string, string>();
  for (const match of css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    const [, key, value] = match;
    if (key && value) vars.set(key, value.trim());
  }
  return vars;
}

function resolve_color(name: string, vars: Map<string, string>): Color {
  const raw = vars.get(name);
  if (!raw) throw new Error(`Missing CSS variable ${name}`);
  const var_ref = raw.match(/^var\((--[a-z0-9-]+)\)$/i);
  if (var_ref?.[1]) return resolve_color(var_ref[1], vars);
  const mix = raw.match(/^color-mix\(in oklch,\s*var\((--[a-z0-9-]+)\),\s*var\((--[a-z0-9-]+)\)\s+([0-9.]+)%\)$/i);
  if (mix?.[1] && mix[2] && mix[3]) {
    const base = resolve_color(mix[1], vars);
    const tint = resolve_color(mix[2], vars);
    const pct = Number(mix[3]) / 100;
    return base.mix(tint, pct, { space: "oklch" });
  }
  return new Color(raw);
}

describe("focus-ring tokens and WCAG 2.2 SC 1.4.11 contrast", () => {
  const palette_vars = parse_vars(palette_css);
  const light_block_index = tokens_css.indexOf(':root[data-theme="light"]');
  const dark_vars = new Map([...palette_vars, ...parse_vars(tokens_css.slice(0, light_block_index))]);
  const light_vars = new Map([...dark_vars, ...parse_vars(tokens_css.slice(light_block_index))]);

  it("defines shared focus-ring tokens in tokens.css", () => {
    expect(dark_vars.get("--focus-ring-width")).toBe("2px");
    expect(dark_vars.get("--focus-ring-offset")).toBe("2px");
    expect(dark_vars.get("--focus-ring-color")).toBe("var(--focus)");
    expect(light_vars.get("--focus")).toBe("var(--blue-600)");
  });

  it("meets >= 3:1 WCAG 2.2 contrast for --focus in dark theme against --bg, --card-inner, and --frame", () => {
    const focus = resolve_color("--focus", dark_vars);
    for (const surface of ["--bg", "--card-inner", "--frame"]) {
      const ratio = focus.contrast(resolve_color(surface, dark_vars), "WCAG21");
      expect(ratio, `dark --focus vs ${surface}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("meets >= 3:1 WCAG 2.2 contrast for --focus in light theme against --bg, --card-inner, and --frame", () => {
    const focus = resolve_color("--focus", light_vars);
    for (const surface of ["--bg", "--card-inner", "--frame"]) {
      const ratio = focus.contrast(resolve_color(surface, light_vars), "WCAG21");
      expect(ratio, `light --focus vs ${surface}`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("focus.css utility stylesheet", () => {
  it("provides direct, delegated :has(:focus-visible), fallback, and forced-colors rules", () => {
    expect(focus_css).toContain(".focus-ring:focus-visible");
    expect(focus_css).toContain(".focus-ring-within:has(:focus-visible)");
    expect(focus_css).toContain("@supports not selector(:has(*))");
    expect(focus_css).toContain(".focus-ring-within:focus-within");
    expect(focus_css).toContain("@media (forced-colors: active)");
    expect(focus_css).toContain("outline-color: Highlight");
  });
});

describe("TextField focus styles", () => {
  it("uses shared focus-ring tokens and does not suppress :focus-visible outline on card/bevel variants", () => {
    expect(controls_ts).toContain('outline: { ":focus-visible": "var(--focus-ring-width) solid var(--focus-ring-color)" }');
    expect(controls_ts).toContain('outlineOffset: { ":focus-visible": "var(--focus-ring-offset)" }');
    expect(controls_ts).not.toContain('":focus-visible": "none"');
  });

  it("renders default, card, and bevel TextField variants", () => {
    render(
      <div>
        <TextField label="Default field" variant="default" />
        <TextField label="Card field" variant="card" />
        <TextField label="Bevel field" variant="bevel" />
      </div>,
    );

    expect(screen.getByLabelText("Default field")).toBeTruthy();
    expect(screen.getByLabelText("Card field")).toBeTruthy();
    expect(screen.getByLabelText("Bevel field")).toBeTruthy();
  });
});
