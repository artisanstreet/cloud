import { Effect } from "effect";
import { api } from "@artisanstreet/passwords/api";
import { denied, invalid, origin, type Secret, type Operation } from "@artisanstreet/passwords";
import { dotenv } from "@artisanstreet/passwords/project";
import { parse_license, type License } from "@artisanstreet/passwords/grants";
import { receive } from "@artisanstreet/passwords/exchange";
import {
  accept,
  refresh_project,
  request_link,
  request_project,
  type Application,
} from "@artisanstreet/passwords/provision";
import { configuration, usage, type Arguments, type Configuration } from "./arguments.ts";
import {
  declare,
  environment_file,
  finish_source,
  forget_grant,
  initialize,
  manifest,
  private_path,
  read_grant,
  store_grant,
  write_workload,
  script_plan,
  update_scripts,
  detach_scripts,
} from "./storage.ts";
import { environment, execute, open_link } from "./process.ts";

type Log = (message: string) => void;
export const endpoints = Effect.gen(function* () {
  const server = process.env.ARTISAN_PASSWORDS_API ?? "https://api.artisan.st";
  const site = process.env.ARTISAN_PASSWORDS_SITE ?? "https://artisan.st";
  if (server !== origin(server) || site !== origin(site))
    return yield* denied("Use a secure Passwords endpoint or a local development server.");
  return { server, site, remote: api(server, fetch) };
});
export type Endpoints = Effect.Success<typeof endpoints>;
export type Approve = (host: Endpoints, application: Application) => Operation<Effect.Effect<void>>;

const wait = (host: Endpoints, application: Application) =>
  Effect.gen(function* () {
    const deadline = Date.now() + 300000;
    while (Date.now() < deadline) {
      yield* Effect.sleep(1800);
      const reply = yield* receive(host.remote, application);
      if (reply) return yield* accept(application, reply);
    }
    return yield* denied("The approval expired. Run the command again.");
  });

const ask = (
  host: Endpoints,
  target: Configuration,
  args: Arguments,
  upload: readonly Secret[],
  log: Log,
  approve: Approve | undefined,
  scripts: readonly string[],
) =>
  Effect.gen(function* () {
    const agent = args.values.agent || (args.action === "grant" ? "Workload" : "Artisan CLI");
    const thread = args.values.thread || (args.action === "run" ? "Run command" : args.action);
    if (![agent, thread].every((value) => /^[^\x00-\x1f\x7f]{1,120}$/.test(value)))
      return yield* invalid("Use an agent and thread name of up to 120 characters.");
    const application = yield* request_project(
      host.remote,
      {
        ...target,
        agent,
        thread,
        duration: args.duration,
        ...(args.action === "init" ? { setup: true } : {}),
        ...(scripts.length ? { scripts } : {}),
      },
      upload,
    );
    if (approve) {
      const complete = yield* approve(host, application);
      return yield* wait(host, application).pipe(Effect.ensuring(complete));
    }
    const url = request_link(host.site, application);
    const opened = args.values.manual ? false : yield* open_link(url);
    if (opened) log("Approve access in Artisan Passwords. The request expires in five minutes.");
    else if (!args.values.manual && !process.stderr.isTTY)
      return yield* denied(
        "Couldn’t open a browser here. Retry with --manual before any double dash in a private terminal.",
      );
    else
      log(
        "Open this private approval link in Artisan Passwords. It expires in five minutes.\n" + url,
      );
    return yield* wait(host, application);
  });

const check_target = (target: Configuration, items: readonly Secret[]) =>
  Effect.gen(function* () {
    if (
      items.some(
        (item) => item.project !== target.project || item.environment !== target.environment,
      )
    )
      return yield* denied("This grant belongs to a different project or environment.");
    const secrets = items.filter(
      (item) => !target.variables.length || target.variables.includes(item.variable),
    );
    if (
      !secrets.length ||
      target.variables.some((name) => !secrets.some((item) => item.variable === name))
    )
      return yield* denied("This grant doesn’t include the requested variables.");
    return secrets;
  });

const resolve_values = (
  host: Endpoints,
  target: Configuration,
  args: Arguments,
  path: string,
  license: License | null,
  items: readonly Secret[],
  log: Log,
  approve: Approve | undefined,
  scripts: readonly string[],
) =>
  Effect.gen(function* () {
    const workload = process.env.ARTISAN_PASSWORDS_TOKEN;
    if (workload && args.action !== "init" && args.action !== "grant" && !args.values.once) {
      const response = yield* refresh_project(
        host.remote,
        yield* parse_license(workload.trim()),
        Date.now(),
      );
      return { secrets: yield* check_target(target, response.secrets), connect: false };
    }
    if (
      license &&
      license.expires > Date.now() &&
      args.action !== "init" &&
      args.action !== "grant" &&
      !args.values.once
    ) {
      const response = yield* refresh_project(host.remote, license, Date.now()).pipe(
        Effect.catchTag("Denied", (error) =>
          Effect.gen(function* () {
            yield* forget_grant(path);
            return yield* Effect.fail(error);
          }),
        ),
      );
      const secrets = yield* check_target(target, response.secrets);
      if (response.license.revision > license.revision) yield* store_grant(path, response.license);
      return { secrets, connect: false };
    }
    const result = yield* ask(host, target, args, items, log, approve, scripts);
    const secrets = yield* check_target(target, result.secrets);
    if (args.action === "grant") {
      if (!result.license)
        return yield* denied(
          "Only one run was approved. Allow ongoing access to create a workload grant.",
        );
      yield* write_workload(process.cwd(), args.values.output!, result.license);
    } else if (result.license) {
      const destination =
        args.action === "init"
          ? private_path(process.cwd(), host.server, {
              ...target,
              variables: secrets.map((item) => item.variable),
            })
          : path;
      yield* store_grant(destination, result.license);
    }
    return { secrets, connect: result.connect };
  });

export const workspace = (args: Arguments, log: Log, approve?: Approve) =>
  Effect.gen(function* () {
    if (args.action === "help" || args.action === "version") {
      log(args.action === "help" ? usage : "Artisan Passwords 0.1.0");
      return 0;
    }
    const root = process.cwd();
    if (args.action === "restore-scripts") {
      const restored = yield* detach_scripts(root);
      log(
        restored.length
          ? "Restored " + restored.join(", ") + " in package.json."
          : "No managed package scripts found.",
      );
      return 0;
    }
    const linked = yield* manifest(root);
    const config = yield* configuration(args, root, linked);
    const host = yield* endpoints;
    const source =
      args.action === "init"
        ? yield* environment_file(
            root,
            args.values.file,
            !!args.values["remove-source"],
            !config.variables.length,
          )
        : null;
    const parsed = source?.raw ? yield* dotenv(source.raw, config.project, config.environment) : [];
    const items = parsed.flatMap((item) => (item.content._tag === "Secret" ? [item.content] : []));
    const names = source?.names.length ? source.names : items.map((item) => item.variable);
    const target = names.length ? { ...config, variables: args.variables ?? names } : config;
    if (source?.names.length)
      log("Using variable names from " + source.filename + ". No template values were imported.");
    const path = private_path(root, host.server, target);
    if (args.action === "logout") {
      yield* forget_grant(path);
      log("Local project grant removed. Revoke other copies in People & agents.");
      return 0;
    }
    const license = yield* read_grant(path);
    if (args.action === "status") {
      log(
        [
          config.project,
          config.environment,
          license && license.expires > Date.now()
            ? "Local grant until " + new Date(license.expires).toISOString()
            : "No active local grant",
        ].join(" · "),
      );
      return 0;
    }
    const upload = items.filter((item) => target.variables.includes(item.variable));
    const plan = args.action === "init" ? yield* script_plan(root, args.values.scripts) : null;
    const { secrets, connect } = yield* resolve_values(
      host,
      target,
      args,
      path,
      license,
      upload,
      log,
      approve,
      plan?.names ?? [],
    );
    if (args.action === "run") {
      const complete =
        linked &&
        linked.project === target.project &&
        linked.environment === target.environment &&
        linked.variables.length === secrets.length &&
        linked.variables.every((name) => secrets.some((item) => item.variable === name));
      if (
        complete &&
        !args.values["skip-types"] &&
        !args.values.once &&
        !process.env.CI &&
        !process.env.ARTISAN_PASSWORDS_TOKEN
      ) {
        if (yield* declare(root, secrets))
          log("Updated artisan-env.d.ts for the current variable types.");
      }
      return yield* execute(args.child, yield* environment(process.env, secrets));
    }
    if (args.action === "types" && args.values.check) {
      yield* declare(root, secrets, "check");
      log("Environment types are up to date.");
      return 0;
    }
    if (args.action === "grant") {
      log("Private workload grant saved. Use it as ARTISAN_PASSWORDS_TOKEN.");
      return 0;
    }
    if (source) {
      const scoped = { ...target, variables: secrets.map((item) => item.variable) };
      yield* initialize(root, scoped, secrets);
      if (plan && connect) {
        yield* update_scripts(root, plan);
        log(
          "Connected " +
            plan.names.map((name) => "pnpm " + name).join(", ") +
            ". Undo with pnpm exec artisan-passwords restore-scripts.",
        );
      }
      if (path !== private_path(root, host.server, scoped) && license) yield* forget_grant(path);
      yield* finish_source(root, source, !!args.values["remove-source"], items, secrets);
      if (source.raw && !args.values["remove-source"])
        log(source.filename + " kept and ignored. Review any tracked copies before removing it.");
    } else yield* declare(root, secrets);
    log(
      "Generated types for " +
        secrets.length +
        " variables in " +
        target.project +
        " · " +
        target.environment +
        ".",
    );
    return 0;
  });
