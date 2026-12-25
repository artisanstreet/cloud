import { expect, it } from "vitest";
import { editor_download } from "../../../src/lib/landing/download.ts";

const web_editor = "https://editor.test";

it.each([
  ["Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Windows", "Artisan-Editor-x86_64.exe"],
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "Mac", "Artisan-Editor-macos-aarch64.dmg"],
  ["Mozilla/5.0 (X11; Linux x86_64)", "Linux", "Artisan-Editor-linux-x86_64.tar.gz"],
])("matches the download label and release asset for %s", (agent, system, asset) => {
  const download = editor_download(agent, web_editor);
  expect(download.label).toBe(`Download for ${system}`);
  expect(download.href).toBe(
    `https://github.com/artisanstreet/editor/releases/latest/download/${asset}`,
  );
});

it.each([
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Mobile/15E148",
  "Mozilla/5.0 (Linux; Android 14)",
  "Mozilla/5.0 (X11; CrOS x86_64)",
  "Mozilla/5.0 (X11; Linux aarch64)",
  "Mozilla/5.0 (Windows NT 10.0; ARM64)",
  null,
])("opens the web Editor instead of an incompatible binary for %s", (agent) => {
  expect(editor_download(agent, web_editor).href).toBe(web_editor);
});
