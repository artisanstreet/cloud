import { Effect } from "effect";
import { expect, it } from "vitest";
import { editor_download } from "../../../src/lib/landing/download.ts";

it("prefers the host architecture over an emulated Windows browser", async () => {
  const url = await Effect.runPromise(editor_download({
    userAgent: "Windows NT 10.0; Win64; x64",
    userAgentData: { platform: "Windows", getHighEntropyValues: async () => ({ architecture: "arm" }) },
  }));
  expect(url).toContain("Artisan-Editor-aarch64.exe");
});

it("uses the Windows user agent when architecture hints are blocked", async () => {
  const url = await Effect.runPromise(editor_download({
    userAgent: "Windows NT 10.0; ARM64",
    userAgentData: { platform: "Windows", getHighEntropyValues: () => Promise.reject(new Error("blocked")) },
  }));
  expect(url).toContain("Artisan-Editor-aarch64.exe");
});

it("does not select Windows ARM from a different operating system", async () => {
  const url = await Effect.runPromise(editor_download({
    userAgent: "Linux aarch64",
    userAgentData: { platform: "Linux", getHighEntropyValues: async () => ({ architecture: "arm" }) },
  }));
  expect(url).toContain("Artisan-Editor-x86_64.exe");
});
