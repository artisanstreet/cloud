import { Match } from "effect";

const latest = "https://github.com/artisanstreet/editor/releases/latest";

const downloads = {
  Windows: {
    label: "Download for Windows",
    icon: "windows",
    title: "Artisan Editor for Windows (x86-64)",
    href: `${latest}/download/Artisan-Editor-x86_64.exe`,
  },
  Mac: {
    label: "Download for Mac",
    icon: "download",
    title: "Artisan Editor for Apple silicon (macOS 14 or later)",
    href: `${latest}/download/Artisan-Editor-macos-aarch64.tar.gz`,
  },
  Linux: {
    label: "Download for Linux",
    icon: "download",
    title: "Artisan Editor for Linux (x86-64)",
    href: `${latest}/download/Artisan-Editor-linux-x86_64`,
  },
  Other: {
    label: "View downloads",
    icon: "download",
    title: "All Artisan Editor downloads",
    href: latest,
  },
} as const;

export const editor_download = (user_agent: string | null) =>
  Match.value(user_agent ?? "").pipe(
    Match.when((ua) => /Android|Mobile|iPhone|iPad|iPod|CrOS|Windows Phone/i.test(ua), () => downloads.Other),
    Match.when((ua) => /Macintosh|Mac OS X/i.test(ua), () => downloads.Mac),
    Match.when((ua) => /\b(?:ARM\w*|aarch64|i[3-6]86|riscv\w*|ppc\w*)\b/i.test(ua), () => downloads.Other),
    Match.when((ua) => /\bWindows\b/i.test(ua), () => downloads.Windows),
    Match.when((ua) => /\bLinux\b/i.test(ua), () => downloads.Linux),
    Match.orElse(() => downloads.Other),
  );
