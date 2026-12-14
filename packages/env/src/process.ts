import { spawn } from "node:child_process";
import { Effect } from "effect";
import { type Secret, Unavailable, denied } from "@artisanstreet/passwords";
import { blocked_variable } from "@artisanstreet/passwords/project";

export const environment = (current: NodeJS.ProcessEnv, items: readonly Secret[]) =>
  Effect.gen(function* () {
    const output = Object.fromEntries(
      Object.entries(current).filter(([key]) => !/^ARTISAN_(?:PASSWORDS|ENV)_/i.test(key)),
    );
    const json: string[] = [];
    for (const item of items) {
      if (blocked_variable.test(item.variable) || item.value.includes("\0"))
        return yield* denied("Remove unsafe process settings before running.");
      output[item.variable] = item.value;
      if (item.format === "json") json.push(item.variable);
    }
    output.ARTISAN_ENV_JSON = JSON.stringify(json);
    return output;
  });

const failed = () =>
  new Unavailable({
    message: "Passwords couldn’t start that command. Check the executable and arguments.",
  });
export const execute = (argv: readonly string[], env: NodeJS.ProcessEnv) =>
  Effect.callback<number, Unavailable>((resume) => {
    const child = spawn(argv[0]!, argv.slice(1), { env, stdio: "inherit", shell: false });
    const interrupt = () => child.kill("SIGINT");
    const terminate = () => child.kill("SIGTERM");
    const release = () => {
      process.off("SIGINT", interrupt);
      process.off("SIGTERM", terminate);
    };
    process.on("SIGINT", interrupt);
    process.on("SIGTERM", terminate);
    child.once("error", () => {
      release();
      resume(Effect.fail(failed()));
    });
    child.once("exit", (code, signal) => {
      release();
      resume(Effect.succeed(code ?? (signal === "SIGINT" ? 130 : 143)));
    });
    return Effect.sync(() => {
      release();
      terminate();
    });
  });

const launch = (argv: readonly string[]) =>
  Effect.callback<boolean>((resume) => {
    const child = spawn(argv[0]!, argv.slice(1), { stdio: "ignore", shell: false });
    child.once("error", () => resume(Effect.succeed(false)));
    child.once("exit", (code) => resume(Effect.succeed(code === 0)));
    const timer = setTimeout(() => {
      child.unref();
      resume(Effect.succeed(true));
    }, 1500);
    child.once("close", () => clearTimeout(timer));
    return Effect.sync(() => clearTimeout(timer));
  });

export const open_link = (url: string) =>
  Effect.gen(function* () {
    const windows = ["rundll32.exe", "url.dll,FileProtocolHandler", url];
    if (process.platform === "darwin") return yield* launch(["open", url]);
    if (process.platform === "win32") return yield* launch(windows);
    if (process.env.WSL_INTEROP || process.env.WSL_DISTRO_NAME) {
      if (yield* launch(["wslview", url])) return true;
      if (yield* launch(windows)) return true;
    }
    return yield* launch(["xdg-open", url]);
  });
