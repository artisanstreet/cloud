import { expect, it, vi } from "vitest";
import { GET } from "../../../../src/routes/editor/download/+server.ts";

vi.mock("$app/env/public", () => ({ VITE_EDITOR_ORIGIN: "https://editor.test" }));

it("sends the README's download link straight to the visitor's build", () => {
  const request = new Request("https://artisan.st/editor/download", {
    headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" },
  });
  const event = { request, cookies: { get: () => undefined } } as unknown as Parameters<typeof GET>[0];
  expect(() => GET(event)).toThrow(
    expect.objectContaining({
      status: 302,
      location: expect.stringMatching(/Artisan-Editor-x86_64\.exe$/),
    }),
  );
});
