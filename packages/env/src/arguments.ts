import { basename } from "node:path";
import { parseArgs } from "node:util";
import { Effect, Schema } from "effect";
import { Invalid, decode, invalid, variable_name, environment_id } from "@artisanstreet/passwords";
import { blocked_variable } from "@artisanstreet/passwords/project";

const name = Schema.String.check(Schema.isBetweenLength(1, 120));
export const Configuration = Schema.Struct({
  project: name,
  environment: name,
  variables: Schema.Array(name).check(Schema.isMaxLength(128)),
});
export type Configuration = typeof Configuration.Type;

const parse = (argv: readonly string[]) =>
  Effect.try({
    try: () =>
      parseArgs({
        args: [...argv],
        strict: true,
        allowPositionals: true,
        options: {
          project: { type: "string", short: "p" },
          environment: { type: "string", short: "e" },
          file: { type: "string", short: "f" },
          only: { type: "string" },
          agent: { type: "string" },
          thread: { type: "string" },
          minutes: { type: "string" },
          manual: { type: "boolean" },
          scripts: { type: "string" },
          once: { type: "boolean" },
          check: { type: "boolean" },
          "skip-types": { type: "boolean" },
          output: { type: "string", short: "o" },
          "remove-source": { type: "boolean" },
          help: { type: "boolean", short: "h" },
          version: { type: "boolean", short: "v" },
        },
      }),
    catch: () =>
      new Invalid({ message: "Invalid options. Run artisan-passwords --help for usage." }),
  });
export const arguments_of = (argv: readonly string[]) =>
  Effect.gen(function* () {
    const separator = argv.indexOf("--");
    const { positionals, values } = yield* parse(separator < 0 ? argv : argv.slice(0, separator));
    const command = values.help ? "help" : values.version ? "version" : (positionals[0] ?? "help");
    if (positionals.length > 1) return yield* invalid("Put the command and arguments after --.");
    const action = yield* decode(
      Schema.Literals([
        "help",
        "version",
        "init",
        "run",
        "types",
        "status",
        "grant",
        "logout",
        "restore-scripts",
        "mcp",
      ]),
      command,
      "Unknown command. Run artisan-passwords --help.",
    );
    const child = separator < 0 ? [] : argv.slice(separator + 1);
    if (action === "run" && !child[0])
      return yield* invalid("Use artisan-passwords run -- <command> [args].");
    if (action !== "run" && child.length) return yield* invalid("Only run accepts a command.");
    if (action !== "init" && (values.file || values["remove-source"]))
      return yield* invalid("File options only apply during init.");
    if (action !== "init" && values.scripts !== undefined)
      return yield* invalid("Use --scripts with init.");
    if (action !== "types" && values.check) return yield* invalid("Use --check with types.");
    if (action !== "run" && values["skip-types"])
      return yield* invalid("Use --skip-types with run.");
    if (action === "grant" && (!values.output || values.once))
      return yield* invalid("Choose a new private grant file with --output.");
    const duration = values.once ? 0 : Number(values.minutes ?? (action === "grant" ? 1440 : 480));
    if (!Number.isSafeInteger(duration) || duration < 0 || duration > 525600)
      return yield* invalid("Choose a duration of up to 525,600 minutes.");
    const variables = values.only?.split(",").map((name) => name.trim());
    return { action, child, values, duration, variables };
  });
export type Arguments = Effect.Success<ReturnType<typeof arguments_of>>;

export const configuration = (args: Arguments, root: string, manifest: Configuration | null) =>
  Effect.gen(function* () {
    const fallback = basename(root)
      .replace(/[^a-zA-Z0-9_ .-]/g, "-")
      .replace(/^[^a-zA-Z0-9]+/, "")
      .slice(0, 120);
    const target = yield* decode(
      Configuration,
      {
        project: args.values.project ?? manifest?.project ?? fallback,
        environment: args.values.environment ?? manifest?.environment ?? "Development",
        variables: Array.from(new Set(args.variables ?? manifest?.variables ?? [])),
      },
      "Choose a project, environment and up to 128 variables.",
    );
    if (![target.project, target.environment].every(environment_id))
      return yield* invalid("Use a project and environment without path separators.");
    if (target.variables.some((name) => !variable_name.test(name) || blocked_variable.test(name)))
      return yield* invalid("Review the requested variable names.");
    return target;
  });

export const usage = [
  "Artisan Passwords",
  "",
  "  artisan-passwords init [--file .env] [--project name] [--environment Development] [--scripts dev,start]",
  "  artisan-passwords run [--only KEY,OTHER] [--once] [--skip-types] -- <command> [args]",
  "  artisan-passwords types [--check]",
  "  artisan-passwords status",
  "  artisan-passwords grant --minutes 1440 --output <private file outside the project>",
  "  artisan-passwords logout",
  "  artisan-passwords restore-scripts",
  "  artisan-passwords mcp",
  "",
  "Without .env or a manifest, setup reads names from .env.example, .env.sample or .env.template. Enter missing values in Passwords. Use --only KEY,OTHER to request specific names.",
  "Setup offers to connect existing dev and start package scripts. Use --scripts none to skip or name up to eight scripts. Restore them with restore-scripts.",
  "Local runs refresh linked env types. Use types --check to detect stale declarations without rewriting them.",
  "Use --manual to open the private approval link on another device.",
  "Use --agent and --thread to identify the requesting task.",
  "Use init --remove-source only after reviewing the file. It removes an unmodified source after every value is verified.",
  "Pass a workload grant via ARTISAN_PASSWORDS_TOKEN. Keep the token outside source control.",
].join("\n");
