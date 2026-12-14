import { ConfigProvider, Effect, Option, Schema } from "effect";
import {
  type Entry,
  type Fields,
  type Secret,
  Secret as Variable,
  fields,
  permission,
  type Access,
} from "./model.ts";
import { environment_id, variable_name } from "./items.ts";
import { Invalid, denied, invalid } from "./error.ts";

export const blocked_variable =
  /^(?:__proto__|constructor|prototype|ARTISAN_PASSWORDS_.*|ARTISAN_ENV_.*|NODE_OPTIONS|NODE_PATH|PATH|PATHEXT|SHELL|COMSPEC|BASH_ENV|ENV|ZDOTDIR|LD_.*|DYLD_.*|GIT_SSH.*|PYTHONPATH|RUBYOPT|PERL5OPT|IFS)$/i;
const as_json = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json));
export const infer_format = (value: string) => {
  const parsed = Option.getOrUndefined(as_json(value));
  if (
    typeof parsed === "boolean" ||
    (typeof parsed === "number" && Number.isSafeInteger(parsed)) ||
    (parsed && typeof parsed === "object")
  )
    return "json";
  return "string";
};

export const dotenv_names = (source: string) =>
  Effect.gen(function* () {
    const lines = source.replaceAll(/\r\n?/g, "\n").split("\n");
    const keys = new Set<string>();
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index]!.trimStart();
      if (!line || line.startsWith("#")) continue;
      const declaration = /^(?:export[ \t]+)?([^\s=]+)[ \t]*=[ \t]*(.*)$/.exec(line);
      if (!declaration) return yield* invalid("Check the variable on line " + (index + 1) + ".");
      const name = declaration[1]!;
      if (!variable_name.test(name) || blocked_variable.test(name))
        return yield* invalid(
          "Remove unsafe process settings from the .env file before importing.",
        );
      if (keys.has(name))
        return yield* invalid("Keep one definition per variable in the .env file.");
      keys.add(name);
      const value = declaration[2]!;
      const quote = value[0];
      if (quote !== '"' && quote !== "'" && quote !== "`") continue;
      let part = value;
      let cursor = 1;
      while (true) {
        while (cursor < part.length && part[cursor] !== quote)
          cursor += part[cursor] === "\\" ? 2 : 1;
        if (part[cursor] === quote) {
          if (!/^[ \t]*(?:#.*)?$/.test(part.slice(cursor + 1)))
            return yield* invalid("Check the quoted value on line " + (index + 1) + ".");
          break;
        }
        index++;
        if (index >= lines.length)
          return yield* invalid("Close the quoted value in the .env file.");
        cursor = 0;
        part = lines[index]!;
      }
    }
    if (!keys.size) return yield* invalid("Add variables to the .env file first.");
    return [...keys];
  });

export const dotenv = (source: string, project: string, environment: string) =>
  Effect.gen(function* () {
    if (![project, environment].every(environment_id))
      return yield* invalid("Enter a project and environment.");
    const keys = yield* dotenv_names(source);
    const error = () => new Invalid({ message: "Check the .env file for malformed variables." });
    const provider = yield* Effect.try({
      try: () =>
        ConfigProvider.fromDotEnvContents(source, {
          expandVariables: false,
          preserveEmptyStrings: true,
        }),
      catch: error,
    });
    const added: Fields[] = [];
    for (const variable of keys) {
      const item = yield* provider.load([variable]).pipe(Effect.mapError(error));
      if (item?.value === undefined) return yield* Effect.fail(error());
      const value = item.value;
      added.push(
        fields(
          variable,
          Variable.make({ project, environment, variable, value, format: infer_format(value) }),
        ),
      );
    }
    return added;
  });

export const environment_secrets = (
  entries: readonly Entry[],
  project: string,
  environment: string,
) =>
  entries.flatMap((entry) => {
    const secret = entry.fields.content;
    return entry.trashed === null &&
      secret._tag === "Secret" &&
      secret.project === project &&
      secret.environment === environment
      ? [{ entry, secret }]
      : [];
  });

export const approved_environment = (
  entries: readonly Entry[],
  access: Access,
  project: string,
  environment: string,
  names: readonly string[],
) =>
  Effect.gen(function* () {
    const selected = environment_secrets(entries, project, environment).filter(
      ({ secret }) => !names.length || names.includes(secret.variable),
    );
    if (
      !selected.length ||
      names.some((name) => !selected.some(({ secret }) => name === secret.variable))
    )
      return yield* invalid("This environment doesn’t contain all requested variables.");
    if (
      selected.some(
        ({ entry, secret }) =>
          permission(access.policy, entry, "credentials") === "Never" ||
          blocked_variable.test(secret.variable),
      )
    ) {
      return yield* denied("This request includes a variable that agents can’t use.");
    }
    return selected.map(({ secret }) => secret);
  });

const type_of = (value: Schema.Json, depth = 0): string => {
  if (depth > 16) return "unknown";
  if (value === null) return "null";
  if (Array.isArray(value)) {
    const kinds = new Set(value.map((item) => type_of(item, depth + 1)));
    return "ReadonlyArray<" + (Array.from(kinds).sort().join(" | ") || "unknown") + ">";
  }
  if (typeof value === "object") {
    return (
      "{ " +
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([name, item]) => "readonly " + JSON.stringify(name) + ": " + type_of(item, depth + 1))
        .join("; ") +
      " }"
    );
  }
  return typeof value;
};

export const declarations = (items: readonly Secret[]) => {
  const properties = [...items]
    .sort((a, b) => (a.variable < b.variable ? -1 : a.variable > b.variable ? 1 : 0))
    .map((item) => {
      const type =
        item.format === "json"
          ? Option.match(as_json(item.value), {
              onSome: (value) => type_of(value),
              onNone: () => "unknown",
            })
          : "string";
      return "    readonly " + JSON.stringify(item.variable) + ": " + type;
    });
  return [
    'import "@artisanstreet/env"',
    "",
    'declare module "@artisanstreet/env" {',
    "  interface Environment {",
    ...properties,
    "  }",
    "}",
    "",
  ].join("\n");
};
