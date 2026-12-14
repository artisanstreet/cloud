import { Effect, Match } from "effect";

type Browser = {
  readonly userAgent: string;
  readonly userAgentData?: {
    readonly platform: string;
    getHighEntropyValues(keys: string[]): Promise<{ architecture?: string }>;
  };
};

const releases = "https://github.com/artisanstreet/editor/releases/latest/download";
export const windows_x64 = releases + "/Artisan-Editor-x86_64.exe";
const windows_arm = releases + "/Artisan-Editor-aarch64.exe";

export const editor_download = ({ userAgent, userAgentData }: Browser) => {
  const fallback = /Windows[^)]*\b(?:ARM64|aarch64)\b/i.test(userAgent) ? windows_arm : windows_x64;
  return Match.value(userAgentData).pipe(
    Match.when({ platform: "Windows" }, (data) =>
      Effect.tryPromise(() => data.getHighEntropyValues(["architecture"])).pipe(
        Effect.map(({ architecture }) => Match.value(architecture).pipe(
          Match.when("arm", () => windows_arm),
          Match.when("x86", () => windows_x64),
          Match.orElse(() => fallback),
        )),
        Effect.orElseSucceed(() => fallback),
      ),
    ),
    Match.orElse(() => Effect.succeed(fallback)),
  );
};
