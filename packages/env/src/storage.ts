import { homedir } from "node:os";
import { dirname, join, resolve, relative, isAbsolute, sep } from "node:path";
import { lstat, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { Effect, Schema } from "effect";
import {
  Crypto,
  Unavailable,
  denied,
  invalid,
  decode,
  type Secret,
} from "@artisanstreet/passwords";
import { declarations, dotenv_names } from "@artisanstreet/passwords/project";
import { type License, parse_license, encode_license } from "@artisanstreet/passwords/grants";
import { plan_scripts, restore_scripts, type ScriptPlan } from "./scripts.ts";
import { Configuration } from "./arguments.ts";

const missing = (e: unknown) =>
  typeof e === "object" && e !== null && "code" in e && e.code === "ENOENT";
const io = <T>(call: () => Promise<T>, message = "Passwords couldn’t access a project file.") =>
  Effect.tryPromise({ try: call, catch: () => new Unavailable({ message }) });
const inspect = (path: string) =>
  Effect.tryPromise(() => lstat(path)).pipe(
    Effect.catch((e) =>
      missing(e.cause)
        ? Effect.succeed(null)
        : Effect.fail(new Unavailable({ message: "Check permissions on the project files." })),
    ),
  );
const folder = (path: string) =>
  Effect.gen(function* () {
    const old = yield* inspect(path);
    if (old && !old.isDirectory())
      return yield* denied("Expected a directory, not a file or symbolic link.");
    if (!old) yield* io(() => mkdir(path, { recursive: true, mode: 0o700 }));
  });
const load = (path: string, secret = false) =>
  Effect.gen(function* () {
    const old = yield* inspect(path);
    if (!old) return null;
    if (!old.isFile() || old.size > 1000000)
      return yield* invalid("Use a regular file smaller than 1 MB.");
    if (
      secret &&
      process.platform !== "win32" &&
      ((old.mode & 0o077) !== 0 || old.uid !== process.getuid?.())
    )
      return yield* denied("The grant file must be private to this user.");
    return yield* io(() => readFile(path, "utf8"));
  });
const save = (path: string, text: string, mode = 0o600) =>
  Effect.gen(function* () {
    const temporary = path + "." + (yield* Crypto.id);
    yield* io(() => writeFile(temporary, text, { mode, flag: "wx" }));
    yield* io(() => rename(temporary, path)).pipe(
      Effect.onError(() => Effect.ignore(io(() => unlink(temporary)))),
    );
  });

export const script_plan = (root: string, chosen?: string) =>
  Effect.gen(function* () {
    if (chosen === "none") return null;
    const text = yield* load(join(root, "package.json"));
    if (text === null && chosen !== undefined)
      return yield* invalid("Choose a project containing a package.json file.");
    if (text === null) return null;
    const plan = yield* plan_scripts(text, chosen);
    return plan.names.length ? plan : null;
  });

export const update_scripts = (root: string, plan: ScriptPlan) =>
  Effect.gen(function* () {
    if (plan.before === plan.after) return;
    const path = join(root, "package.json");
    const info = yield* inspect(path);
    if (!info || !info.isFile() || (yield* load(path)) !== plan.before)
      return yield* denied(
        "package.json changed during review. Run setup again to connect its scripts.",
      );
    yield* save(path, plan.after, info.mode & 0o777);
  });

export const detach_scripts = (root: string) =>
  Effect.gen(function* () {
    const text = yield* load(join(root, "package.json"));
    if (!text) return [];
    const edit = yield* restore_scripts(text);
    yield* update_scripts(root, edit);
    return edit.names;
  });

const config_path = (root: string) => join(root, ".artisan", "passwords.json");
export const manifest = (root: string) =>
  Effect.gen(function* () {
    const parent = yield* inspect(join(root, ".artisan"));
    if (parent && !parent.isDirectory()) return yield* denied("Use a local .artisan directory.");
    const raw = yield* load(config_path(root));
    return raw === null
      ? null
      : yield* decode(Schema.fromJsonString(Configuration), raw, "Check .artisan/passwords.json.");
  });

export const environment_file = (
  root: string,
  name: string | undefined,
  remove: boolean,
  discover = true,
) =>
  Effect.gen(function* () {
    const filename = name ?? ".env";
    if (!/^\.env(?:\.[a-zA-Z0-9_-]+)*$/.test(filename))
      return yield* invalid("Choose a .env file at the project root.");
    const path = join(root, filename);
    const raw = yield* load(path);
    if (raw === null && (name || remove))
      return yield* invalid("The requested .env file doesn’t exist.");
    if (!name && raw === null && discover) {
      for (const example of [".env.example", ".env.sample", ".env.template"]) {
        const template = yield* load(join(root, example));
        if (template?.trim())
          return {
            path: join(root, example),
            filename: example,
            raw: null,
            names: yield* dotenv_names(template),
          };
      }
    }
    if (raw !== null && /\.(?:sample|example|template)$/i.test(filename)) {
      if (remove) return yield* denied("Template files are kept in the project.");
      return { path, filename, raw: null, names: yield* dotenv_names(raw) };
    }
    return { path, raw, filename, names: [] as readonly string[] };
  });

export const declare = (
  root: string,
  secrets: readonly Secret[],
  mode: "write" | "check" = "write",
) =>
  Effect.gen(function* () {
    const source = join(root, "src");
    const src = yield* inspect(source);
    if (src && !src.isDirectory()) return yield* denied("Use a local src directory.");
    const plain = join(root, "artisan-env.d.ts");
    const nested = join(source, "artisan-env.d.ts");
    const top = yield* load(plain);
    const below = src ? yield* load(nested) : null;
    if (top !== null && below !== null)
      return yield* denied("Keep a single artisan-env.d.ts in the project or its src folder.");
    const path = src && top === null ? nested : plain;
    const old = below ?? top;
    const generated = declarations(secrets);
    if (old?.replaceAll("\r\n", "\n") === generated) return false;
    if (mode === "check")
      return yield* denied(
        "Environment types are out of date. Run pnpm exec artisan-passwords types.",
      );
    if (
      old !== null &&
      !/^import\s+["']@artisanstreet\/env["'];?\s+declare\s+module\s+["']@artisanstreet\/env["']\s*\{\s*interface\s+Environment\s*\{/.test(
        old,
      )
    )
      return yield* denied("Move the existing artisan-env.d.ts before generating types.");
    if (Buffer.byteLength(generated, "utf8") > 1000000)
      return yield* invalid("Choose fewer variables to keep generated types below 1 MB.");
    yield* save(path, generated);
    return true;
  });

export const initialize = (
  root: string,
  configuration: Configuration,
  secrets: readonly Secret[],
) =>
  Effect.gen(function* () {
    const path = config_path(root);
    yield* folder(dirname(path));
    yield* declare(root, secrets);
    yield* save(path, JSON.stringify(configuration, null, 2) + "\n");
  });

export const finish_source = (
  root: string,
  source: Effect.Success<ReturnType<typeof environment_file>>,
  remove: boolean,
  items: readonly Secret[],
  accepted: readonly Secret[],
) =>
  Effect.gen(function* () {
    if (!source.raw) return;
    const ignore = join(root, ".gitignore");
    const old = (yield* load(ignore)) ?? "";
    if (
      !old.split(/\r?\n/).some((line) => line === source.filename || line === "/" + source.filename)
    )
      yield* save(
        ignore,
        old + (old && !old.endsWith("\n") ? "\n" : "") + "/" + source.filename + "\n",
      );
    if (!remove) return;
    const exact = items.map((item) => item.variable + "=" + item.value).join("\n");
    if (
      source.raw.replaceAll("\r\n", "\n").replace(/\n$/, "") !== exact ||
      !items.length ||
      !items.every((item) =>
        accepted.some(
          (secret) =>
            secret.variable === item.variable &&
            secret.value === item.value &&
            secret.format === item.format,
        ),
      ) ||
      (yield* load(source.path)) !== source.raw
    )
      return yield* denied(
        "Kept the source file because its contents differ from the saved values.",
      );
    yield* io(() => unlink(source.path));
  });

export const private_path = (root: string, server: string, configuration: Configuration) =>
  join(
    process.env.XDG_CONFIG_HOME || join(homedir(), ".config"),
    "artisan-street",
    "passwords",
    "grants",
    Crypto.digest(
      JSON.stringify([
        root,
        server,
        configuration.project,
        configuration.environment,
        [...configuration.variables].sort(),
      ]),
    ),
  );

export const read_grant = (path: string) =>
  Effect.gen(function* () {
    const raw = yield* load(path, true);
    return raw ? yield* parse_license(raw.trim()) : null;
  });
export const store_grant = (path: string, license: License) =>
  Effect.gen(function* () {
    yield* folder(dirname(path));
    yield* save(path, encode_license(license) + "\n");
  });
export const forget_grant = (path: string) =>
  Effect.gen(function* () {
    if (yield* inspect(path)) yield* io(() => unlink(path));
  });
export const write_workload = (root: string, name: string, license: License) =>
  Effect.gen(function* () {
    const path = resolve(root, name);
    const outside = relative(root, path);
    if (!outside.startsWith(".." + sep) && !isAbsolute(outside))
      return yield* denied("Keep workload grants outside the project.");
    yield* io(
      () => writeFile(path, encode_license(license) + "\n", { flag: "wx", mode: 0o600 }),
      "Choose a new private file in an existing directory.",
    );
  });
