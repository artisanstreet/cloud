import { Match } from "effect";

const latest = "https://github.com/artisanstreet/editor/releases/latest/download";

const windows = {
  label: "Download for Windows",
  icon: "windows",
  title: "Artisan Editor for Windows (x86-64)",
  href: `${latest}/Artisan-Editor-x86_64.exe`,
} as const;

const mac = {
  label: "Download for Mac",
  icon: "apple",
  title: "Artisan Editor for Apple silicon (macOS 14 or later)",
  href: `${latest}/Artisan-Editor-macos-aarch64.dmg`,
} as const;

const linux = {
  label: "Download for Linux",
  icon: "tux",
  title: "Artisan Editor for Linux (x86-64)",
  href: `${latest}/Artisan-Editor-linux-x86_64.tar.gz`,
} as const;

export const editor_download = (user_agent: string | null, web_editor: string) => {
  const in_browser = {
    label: "Open in your browser",
    icon: "browser",
    title: "Artisan Editor on the web",
    href: web_editor,
  } as const;

  return Match.value(user_agent ?? "").pipe(
    Match.when(
      (ua) => /Android|Mobile|iPhone|iPad|iPod|CrOS|Windows Phone/i.test(ua),
      () => in_browser,
    ),
    Match.when(
      (ua) => /Macintosh|Mac OS X/i.test(ua),
      () => mac,
    ),
    Match.when(
      (ua) => /\b(?:ARM\w*|aarch64|i[3-6]86|riscv\w*|ppc\w*)\b/i.test(ua),
      () => in_browser,
    ),
    Match.when(
      (ua) => /\bWindows\b/i.test(ua),
      () => windows,
    ),
    Match.when(
      (ua) => /\bLinux\b/i.test(ua),
      () => linux,
    ),
    Match.orElse(() => in_browser),
  );
};

export type EditorDownload = ReturnType<typeof editor_download>;
