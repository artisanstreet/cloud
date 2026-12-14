import { expect, it } from "vitest";
import { GET } from "../../../../src/routes/editor/download/+server.ts";

it.each([
  ["Mozilla/5.0 (X11; Linux x86_64)", "/download/Artisan-Editor-linux-x86_64"],
  ["Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "/download/Artisan-Editor-x86_64.exe"],
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "/download/Artisan-Editor-macos-aarch64.tar.gz"],
  ["Mozilla/5.0 (Linux; Android 14)", ""],
])("sends README visitors to the supported release for %s", (agent, path) => {
  const request = new Request("https://artisan.st/editor/download?url=https://example.org/", {
    headers: { "user-agent": agent },
  });
  const response = GET({ request });
  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe(`https://github.com/artisanstreet/editor/releases/latest${path}`);
});
