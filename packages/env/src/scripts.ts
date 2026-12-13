import { Effect } from "effect";
import { applyEdits, modify, parseTree, type Node, type ParseError } from "jsonc-parser";
import { Invalid, denied, invalid } from "@artisanstreet/passwords";

const backup = (name: string) => "artisan:" + name;
const runner = (name: string) => "artisan-passwords run -- pnpm run " + backup(name);
const malformed = () =>
  new Invalid({ message: "Check package.json for syntax errors or duplicate scripts." });
const safe = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/;
const lifecycle =
  /^(?:pre|post)?(?:install|uninstall|prepare|publish|pack|version|publishOnly|shrinkwrap)$/i;

type Property = { name: string; key: Node; value: Node };
const properties = (object: Node) =>
  Effect.gen(function* () {
    if (object.type !== "object") return yield* Effect.fail(malformed());
    const result = new Map<string, Property>();
    for (const child of object.children ?? []) {
      const [key, value] = child.children ?? [];
      if (!key || !value || typeof key.value !== "string" || result.has(key.value))
        return yield* Effect.fail(malformed());
      result.set(key.value, { name: key.value, key, value });
    }
    return result;
  });

const read = (text: string) =>
  Effect.gen(function* () {
    const errors: ParseError[] = [];
    const tree = yield* Effect.try({
      try: () => parseTree(text, errors, { disallowComments: true, allowTrailingComma: false }),
      catch: malformed,
    });
    if (!tree || errors.length) return yield* Effect.fail(malformed());
    const source = yield* properties(tree);
    const scripts = source.get("scripts")?.value;
    return scripts ? yield* properties(scripts) : new Map<string, Property>();
  });

const wrapped = (scripts: Map<string, Property>, name: string) =>
  safe.test(name) &&
  scripts.get(name)?.value.value === runner(name) &&
  scripts.get(backup(name))?.value.type === "string";

export const plan_scripts = (text: string, chosen?: string) =>
  Effect.gen(function* () {
    const names = Array.from(
      new Set(chosen === undefined ? ["dev", "start"] : chosen.split(",").map((n) => n.trim())),
    );
    if (
      names.length > 8 ||
      names.some(
        (name) => !safe.test(name) || lifecycle.test(name) || /^(?:pre|post)?artisan:/i.test(name),
      )
    )
      return yield* invalid("Select up to eight ordinary package scripts, such as dev or start.");
    const scripts = yield* read(text);
    const changes: Property[] = [];
    for (const name of names) {
      if (wrapped(scripts, name)) continue;
      const current = scripts.get(name);
      const conflict = [backup(name), "pre" + backup(name), "post" + backup(name)].some((id) =>
        scripts.has(id),
      );
      if (
        current?.value.type !== "string" ||
        !current.value.value.trim() ||
        /\bartisan-passwords\s+run\b/.test(current.value.value) ||
        conflict
      ) {
        if (chosen !== undefined)
          return yield* denied(
            "Check that " + name + " exists and " + backup(name) + " is available.",
          );
        continue;
      }
      changes.push(current);
    }
    let next = text;
    for (const { key, value, name } of changes.toSorted((a, b) => b.key.offset - a.key.offset)) {
      const before = text.slice(0, key.offset);
      const indent = before.match(/\r?\n[ \t]*$/)?.[0] ?? (before.endsWith(" ") ? " " : "");
      const prefix =
        text.slice(key.offset, value.offset) +
        JSON.stringify(runner(name)) +
        "," +
        indent +
        JSON.stringify(backup(name));
      next = before + prefix + next.slice(key.offset + key.length);
    }
    return { before: text, after: next, names: changes.map((change) => change.name) };
  });

export type ScriptPlan = Effect.Success<ReturnType<typeof plan_scripts>>;
export const restore_scripts = (text: string) =>
  Effect.gen(function* () {
    const scripts = yield* read(text);
    const names = Array.from(scripts.keys()).filter((name) => wrapped(scripts, name));
    let next = text;
    for (const name of names) {
      const entries = yield* read(next);
      const target = entries.get(name)!;
      const original = entries.get(backup(name))!;
      const next_key = Array.from(entries.keys())[Array.from(entries.keys()).indexOf(name) + 1];
      if (next_key === backup(name)) {
        next =
          next.slice(0, target.key.offset + target.key.length) +
          next.slice(original.key.offset + original.key.length);
        continue;
      }
      const current = next;
      next = yield* Effect.try({
        try: () => {
          const restored = applyEdits(
            current,
            modify(current, ["scripts", name], original.value.value, {}),
          );
          return applyEdits(restored, modify(restored, ["scripts", backup(name)], undefined, {}));
        },
        catch: malformed,
      });
    }
    return { before: text, after: next, names };
  });
