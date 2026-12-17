import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const lib_dir = resolve(import.meta.dirname, "../../../src/lib");
const passwords_dir = resolve(lib_dir, "passwords");

describe("passwords control border tokens and forced-colors support", () => {
  const css = readFileSync(resolve(passwords_dir, "editor.css"), "utf8");
  const field = readFileSync(resolve(passwords_dir, "ui/field.svelte"), "utf8");
  const button = readFileSync(resolve(passwords_dir, "ui/button.svelte"), "utf8");

  it("defines 3:1+ control border tokens for light and dark themes", () => {
    expect(css).toContain("--control-border: oklch(0.58 0.022 264);");
    expect(css).toContain("--control-border-strong: oklch(0.48 0.022 264);");
    expect(css).toContain("--control-border: oklch(0.56 0 0);");
    expect(css).toContain("--control-border-strong: oklch(0.64 0 0);");
  });

  it("uses --control-border on file-selector-button and removes CSS-masked wordmark", () => {
    expect(css).toContain("::file-selector-button");
    expect(css).toContain("border: 1px solid var(--control-border);");
    expect(css).not.toContain('mask: url("../assets/wordmark.svg")');
  });

  it("replaces Outline with CSS borders and forced-colors rules in Field and Button", () => {
    for (const source of [field, button]) {
      expect(source).not.toContain("outline.svelte");
      expect(source).not.toContain("<Outline");
      expect(source).toContain("border: 1px solid var(--control-border)");
      expect(source).toContain("var(--control-border-strong)");
      expect(source).toContain("@media (forced-colors: active)");
      expect(source).toContain("ButtonText");
      expect(source).toContain("GrayText");
      expect(source).toContain("Highlight");
    }
    expect(field).toContain("outline: 2px solid var(--focus)");
  });
});

describe("passwords inline SVG icons and wordmark", () => {
  const icon_source = readFileSync(resolve(passwords_dir, "ui/icon.svelte"), "utf8");
  const gate_source = readFileSync(resolve(passwords_dir, "gate.svelte"), "utf8");
  const icons_dir = resolve(passwords_dir, "icons");

  it("loads static icons via Vite ?raw and injects accessibility attributes on every SVG", () => {
    expect(icon_source).toContain('query: "?raw"');
    expect(icon_source).not.toContain("mask-image");
    expect(icon_source).toContain('aria-hidden="true" focusable="false"');

    const svgs = readdirSync(icons_dir).filter((name) => name.endsWith(".svg"));
    expect(svgs.length).toBeGreaterThan(0);
    for (const file of svgs) {
      const raw = readFileSync(resolve(icons_dir, file), "utf8");
      expect(raw.startsWith("<svg "), file).toBe(true);
      expect(raw, file).toContain('stroke="currentColor"');
    }
  });

  it("renders the Artisan wordmark inline with fill=currentColor in Gate", () => {
    const wordmark = readFileSync(resolve(lib_dir, "assets/wordmark.svg"), "utf8");
    expect(wordmark).toContain('fill="currentColor"');
    expect(wordmark).toContain('role="img" aria-label="Artisan"');
    expect(gate_source).toContain('wordmark.svg?raw');
    expect(gate_source).toContain('aria-hidden="true" focusable="false"');
  });
});
