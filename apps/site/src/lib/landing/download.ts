import { Match } from "effect";

const latest = "https://github.com/artisanstreet/editor/releases/latest";

export const all_downloads = "/editor/download";
export const releases = latest;
export const install_command = `curl -fsSL ${latest}/download/install.sh | sh`;

const windows_command = "ae-windows-x86_64.exe";
export const windows_server = {
  href: `${latest}/download/${windows_command}`,
  command: `.\\${windows_command} install --editor none --forge here`,
} as const;

const linux_folder = "Artisan-Editor-linux-x86_64";
const linux_file = `${linux_folder}.tar.gz`;

export const builds = [
  {
    system: "Windows",
    label: "Download for Windows",
    icon: "windows",
    title: "Artisan Editor for Windows (x86-64)",
    href: `${latest}/download/Artisan-Editor-x86_64.exe`,
    needs: "Requires an x86-64-v3 processor (Intel or AMD with AVX2).",
    steps: "Open the downloaded file to start the Editor.",
    command: null,
  },
  {
    system: "Mac",
    label: "Download for Mac",
    icon: "apple",
    title: "Artisan Editor for Apple silicon (macOS 14 or later)",
    href: `${latest}/download/Artisan-Editor-macos-aarch64.dmg`,
    needs: "A Mac with Apple silicon and macOS 14 or later.",
    steps: "Open the disk image and drag Artisan Editor to Applications.",
    command: null,
  },
  {
    system: "Linux",
    label: "Download for Linux",
    icon: "tux",
    title: "Artisan Editor for Linux (x86-64)",
    href: `${latest}/download/${linux_file}`,
    needs: "Requires Wayland and an x86-64-v3 processor (Intel or AMD with AVX2).",
    steps: "Open a terminal in the download folder to extract and start the Editor.",
    command: `tar -xzf ${linux_file} &&\n  ./${linux_folder}/artisan-editor`,
  },
] as const;

export type Build = (typeof builds)[number];

const [windows, mac, linux] = builds;

const every_download = {
  label: "View downloads",
  icon: "download",
  title: "All Artisan Editor downloads",
  href: all_downloads,
} as const;

export const editor_download = (user_agent: string | null) =>
  Match.value(user_agent ?? "").pipe(
    Match.when(
      (ua) => /Android|Mobile|iPhone|iPad|iPod|CrOS|Windows Phone/i.test(ua),
      () => every_download,
    ),
    Match.when(
      (ua) => /Macintosh|Mac OS X/i.test(ua),
      () => mac,
    ),
    Match.when(
      (ua) => /\b(?:ARM\w*|aarch64|i[3-6]86|riscv\w*|ppc\w*)\b/i.test(ua),
      () => every_download,
    ),
    Match.when(
      (ua) => /\bWindows\b/i.test(ua),
      () => windows,
    ),
    Match.when(
      (ua) => /\bLinux\b/i.test(ua),
      () => linux,
    ),
    Match.orElse(() => every_download),
  );

export type EditorDownload = ReturnType<typeof editor_download>;

export const detected_build = (download: EditorDownload): Build | null =>
  builds.find((build) => build.href === download.href) ?? null;
