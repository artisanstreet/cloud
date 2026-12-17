import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Color from "colorjs.io";
import { describe, expect, it } from "vitest";

const styles_dir = resolve(dirname(fileURLToPath(import.meta.url)), "../src/styles");
const palette_css = readFileSync(resolve(styles_dir, "palette.css"), "utf8");
const tokens_css = readFileSync(resolve(styles_dir, "tokens.css"), "utf8");
const components_css = readFileSync(resolve(styles_dir, "components.css"), "utf8");

function strip_comments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function parse_blocks(css: string): Array<{ selector: string; body: string }> {
  const cleaned = strip_comments(css).replace(/@import\s+[^;]+;/g, "");
  const blocks: Array<{ selector: string; body: string }> = [];
  const pattern = /([^{}@;]+)\{([^{}]*)\}/g;
  for (const match of cleaned.matchAll(pattern)) {
    const selector = match[1]?.trim();
    const body = match[2]?.trim();
    if (selector && body) {
      blocks.push({ selector, body });
    }
  }
  return blocks;
}

function parse_custom_properties(body: string): Record<string, string> {
  const props: Record<string, string> = {};
  const pattern = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  for (const match of body.matchAll(pattern)) {
    const name = match[1]?.trim();
    const value = match[2]?.trim();
    if (name && value) {
      props[name] = value;
    }
  }
  return props;
}

function load_theme_tokens(): { dark: Record<string, string>; light: Record<string, string> } {
  const palette_blocks = parse_blocks(palette_css);
  const token_blocks = parse_blocks(tokens_css);

  const palette_root = palette_blocks.find((block) => block.selector === ":root");
  if (!palette_root) {
    throw new Error("Expected :root block in palette.css");
  }

  const dark_root = token_blocks.find((block) => block.selector === ":root");
  if (!dark_root) {
    throw new Error("Expected :root block in tokens.css");
  }

  const light_block = token_blocks.find(
    (block) =>
      block.selector.includes(':root[data-theme="light"]') &&
      block.selector.includes(':root:has(meta[name="color-scheme"][content="only light"])'),
  );
  if (!light_block) {
    throw new Error("Expected light-theme :root block in tokens.css");
  }

  const palette = parse_custom_properties(palette_root.body);
  const dark = { ...palette, ...parse_custom_properties(dark_root.body) };
  const light = { ...dark, ...parse_custom_properties(light_block.body) };

  return { dark, light };
}

function resolve_token(
  tokens: Record<string, string>,
  name: string,
  seen = new Set<string>(),
): string {
  if (seen.has(name)) {
    throw new Error(`Circular CSS custom property reference involving ${name}`);
  }
  const raw = tokens[name];
  if (!raw) {
    throw new Error(`Undefined CSS custom property ${name}`);
  }
  seen.add(name);
  const var_match = /^var\(\s*(--[a-z0-9-]+)\s*\)$/i.exec(raw);
  if (var_match?.[1]) {
    return resolve_token(tokens, var_match[1], seen);
  }
  return raw;
}

function contrast_ratio(tokens: Record<string, string>, fg: string, bg: string): number {
  const fg_color = new Color(resolve_token(tokens, fg));
  const bg_color = new Color(resolve_token(tokens, bg));
  return fg_color.contrast(bg_color, "WCAG21");
}

const themes = load_theme_tokens();

const neutral_surfaces = [
  "--bg",
  "--bg-raised",
  "--panel",
  "--frame",
  "--surface",
  "--surface-2",
] as const;

const text_tokens = [
  "--ink",
  "--ink-dim",
  "--ink-faint",
  "--text",
  "--muted",
  "--link",
  "--ok",
  "--warn",
  "--err",
] as const;

const non_text_tokens = ["--focus", "--control-edge"] as const;

describe("WCAG 2.2 semantic token contrast", () => {
  for (const [theme_name, tokens] of Object.entries(themes) as Array<
    ["dark" | "light", Record<string, string>]
  >) {
    describe(`${theme_name} theme`, () => {
      it("meets WCAG 2.2 AA (>= 4.5:1) for all semantic text tokens on neutral surfaces", () => {
        for (const fg of text_tokens) {
          for (const bg of neutral_surfaces) {
            const ratio = contrast_ratio(tokens, fg, bg);
            expect(
              ratio,
              `${theme_name}: ${fg} (${resolve_token(tokens, fg)}) on ${bg} (${resolve_token(tokens, bg)}) = ${ratio.toFixed(2)}:1`,
            ).toBeGreaterThanOrEqual(4.5);
          }
        }
      });

      it("meets WCAG 2.2 AA (>= 4.5:1) for --err on --err-surface", () => {
        const ratio = contrast_ratio(tokens, "--err", "--err-surface");
        expect(
          ratio,
          `${theme_name}: --err on --err-surface = ${ratio.toFixed(2)}:1`,
        ).toBeGreaterThanOrEqual(4.5);
      });

      it("meets WCAG 2.2 AA (>= 4.5:1) for primary and danger button ink tokens", () => {
        for (const bg of ["--primary", "--primary-hover", "--primary-active"] as const) {
          const ratio = contrast_ratio(tokens, "--primary-ink", bg);
          expect(
            ratio,
            `${theme_name}: --primary-ink on ${bg} = ${ratio.toFixed(2)}:1`,
          ).toBeGreaterThanOrEqual(4.5);
        }
        for (const bg of ["--danger", "--danger-hover", "--danger-active"] as const) {
          const ratio = contrast_ratio(tokens, "--danger-ink", bg);
          expect(
            ratio,
            `${theme_name}: --danger-ink on ${bg} = ${ratio.toFixed(2)}:1`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      });

      it("meets WCAG 2.2 AA SC 1.4.11 (>= 3.0:1) for focus ring and control edge tokens", () => {
        for (const fg of non_text_tokens) {
          for (const bg of neutral_surfaces) {
            const ratio = contrast_ratio(tokens, fg, bg);
            expect(
              ratio,
              `${theme_name}: ${fg} (${resolve_token(tokens, fg)}) on ${bg} (${resolve_token(tokens, bg)}) = ${ratio.toFixed(2)}:1`,
            ).toBeGreaterThanOrEqual(3.0);
          }
        }
      });
    });
  }

  it("uses --control-edge for unchecked checkbox and switch track borders", () => {
    const blocks = parse_blocks(components_css);
    const check_box = blocks.find((block) => block.selector === ".art-check-box");
    const switch_track = blocks.find((block) => block.selector === ".art-switch-track");

    expect(check_box?.body).toContain("var(--control-edge)");
    expect(check_box?.body).not.toContain("var(--panel-edge)");
    expect(switch_track?.body).toContain("var(--control-edge)");
    expect(switch_track?.body).not.toContain("var(--panel-edge)");
  });
});
