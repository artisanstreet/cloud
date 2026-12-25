import { readdir, readFile as read_file } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

const migrations = new URL("../../db/migrations/", import.meta.url);
const subscriptions = "0024_subscriptions.sql";

const read = (path: string) => read_file(new URL(path, import.meta.url), "utf8");

const before_subscriptions = async () => {
  const db = new PGlite();
  const files = (await readdir(migrations)).filter((file) => file.endsWith(".sql") && file < subscriptions).sort();
  for (const file of files) await db.exec(await read(`../../db/migrations/${file}`));
  await db.exec(await read("./subscriptions/accounts.sql"));
  return db;
};

const stored = async (db: PGlite) => (await db.query(await read("./subscriptions/stored.sql"))).rows;

describe("subscriptions migration", () => {
  it("moves every retired plan to Infinite, leaves Free alone and keeps recorded usage", async () => {
    const db = await before_subscriptions();
    const migration = await read(`../../db/migrations/${subscriptions}`);
    await db.exec(migration);
    const expected = [
      { id: "free", plan: "free", plan_extensions: [], bytes_used: 1 },
      { id: "go", plan: "infinite", plan_extensions: [], bytes_used: 2 },
      { id: "pro", plan: "infinite", plan_extensions: [], bytes_used: 3 },
      { id: "ultra", plan: "infinite", plan_extensions: [], bytes_used: 4 },
    ];
    expect(await stored(db)).toEqual(expected);
    await db.exec(migration);
    expect(await stored(db)).toEqual(expected);
  });

  it("refuses retired plans, Plus without extensions and extensions without Plus", async () => {
    const db = await before_subscriptions();
    await db.exec(await read(`../../db/migrations/${subscriptions}`));
    const write = await read("./subscriptions/write.sql");
    const refused: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
      ["ultra", []],
      ["plus", []],
      ["free", ["adr"]],
      ["plus", ["mail"]],
    ];
    for (const [plan, extensions] of refused) {
      await expect(db.query(write, [plan, extensions]), `${plan} ${extensions.join()}`).rejects.toThrow(/check constraint/);
    }
    await db.query(write, ["plus", ["adr"]]);
  });
});
