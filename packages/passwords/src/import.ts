import { parse } from "csv-parse/browser/esm/sync";
import { Effect, Option, Schema } from "effect";
import { unzipSync as unzip } from "fflate";
import { Invalid, decode, invalid } from "./error.ts";
import { type Fields, type Entry, Card, Contact, Login, Note, Vault, fields } from "./model.ts";
import { valid_content, variable_key, website, type Rotation } from "./items.ts";
import { parse_otp } from "./otp.ts";

const malformed = () =>
  new Invalid({
    message:
      "Choose an unencrypted export from Apple Passwords, Chrome, 1Password, Bitwarden or Artisan.",
  });
const text = (value: unknown) => (typeof value === "string" ? value : "");
const list = (value: unknown) => (Array.isArray(value) ? Array.from<unknown>(value) : []);
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
const clean = (label: string) => label.toLowerCase().replace(/[^a-z0-9]/g, "");
const notes = (...values: string[]) => values.filter(Boolean).join("\n\n");
const login = (
  name: string,
  url: string,
  username: string,
  password: string,
  otp: string,
  note: string,
  tags: string[] = [],
) =>
  Effect.gen(function* () {
    const site = website(url.split(/[,\n](?=https?:)/)[0] ?? "");
    const title = name || URL.parse(site ?? "")?.host || username || "Imported item";
    const parsed = otp ? yield* Effect.option(parse_otp(otp)) : Option.none();
    const setup = Option.getOrNull(parsed);
    const extra = notes(
      note,
      site === null ? url : "",
      otp && !setup ? "Verification setup key\n" + otp : "",
    );
    if (!username && !password && !setup) return fields(title, Note.make({}), extra, tags);
    return fields(
      title,
      Login.make({ website: site ?? "", username, password, otp: setup }),
      extra,
      tags,
    );
  });

const rows_from_csv = (source: string) =>
  Effect.gen(function* () {
    const parsed: unknown = yield* Effect.try({
      try: () => parse(source, { bom: true, skip_empty_lines: true, max_record_size: 1000000 }),
      catch: malformed,
    });
    const [header, ...rows] = yield* decode(
      Schema.Array(Schema.Array(Schema.String)),
      parsed,
      "Check the CSV columns.",
    );
    const names = header?.map(clean) ?? [];
    if (
      !names.some((key) =>
        ["password", "loginpassword", "otp", "otpauth", "logintotp"].includes(key),
      )
    )
      return yield* Effect.fail(malformed());
    return yield* Effect.forEach(rows, (values) => {
      const get = (...keys: string[]) =>
        keys.map((key) => values[names.indexOf(key)]).find(Boolean) ?? "";
      return login(
        get("name", "title"),
        get("url", "website", "loginuri", "urls"),
        get("username", "loginusername", "email"),
        get("password", "loginpassword"),
        get("otpauth", "otp", "logintotp", "totp", "onetimepassword"),
        get("notes", "note", "notesplain"),
        get("tags")
          .split(/[,;]/)
          .map((s) => s.trim())
          .filter(Boolean),
      );
    });
  });

const bitwarden = (value: unknown) =>
  Effect.gen(function* () {
    const row = record(value);
    const title = text(row.name) || "Imported item";
    const custom = list(row.fields)
      .map((field) =>
        [text(record(field).name), text(record(field).value)].filter(Boolean).join(": "),
      )
      .join("\n");
    const note = notes(text(row.notes), custom);
    if (row.login) {
      const data = record(row.login);
      const urls = list(data.uris).map((uri) => text(record(uri).uri));
      return yield* login(
        title,
        urls[0] ?? "",
        text(data.username),
        text(data.password),
        text(data.totp),
        notes(note, ...urls.slice(1)),
      );
    }
    if (row.card) {
      const data = record(row.card);
      return fields(
        title,
        Card.make({
          holder: text(data.cardholderName),
          number: text(data.number),
          expiry: [data.expMonth, data.expYear].map(text).filter(Boolean).join("/"),
          code: text(data.code),
        }),
        note,
      );
    }
    if (row.identity) {
      const data = record(row.identity);
      return fields(
        title,
        Contact.make({
          name: [data.firstName, data.middleName, data.lastName]
            .map(text)
            .filter(Boolean)
            .join(" "),
          phone: text(data.phone),
          email: text(data.email),
          address: [data.address1, data.address2, data.address3]
            .map(text)
            .filter(Boolean)
            .join("\n"),
          city: text(data.city),
          region: text(data.state),
          country: text(data.country),
          postal: text(data.postalCode),
        }),
        note,
      );
    }
    return fields(title, Note.make({}), notes(note, row.sshKey ? JSON.stringify(row.sshKey) : ""));
  });

const one_password = (input: unknown) => {
  const row = record(input);
  const overview = record(row.overview);
  const details = record(row.details);
  const get = (name: string) =>
    text(
      list(details.loginFields)
        .map(record)
        .find((field) => field.designation === name)?.value,
    );
  const items = list(details.sections)
    .flatMap((section) => list(record(section).fields))
    .map(record);
  const otp = items.map((field) => text(record(field.value).totp)).find(Boolean) ?? "";
  const extra = items
    .filter((item) => !record(item.value).totp)
    .map((item) => {
      const value = Object.values(record(item.value))[0];
      return [text(item.title), typeof value === "string" ? value : JSON.stringify(value)]
        .filter(Boolean)
        .join(": ");
    })
    .join("\n");
  return login(
    text(overview.title),
    text(overview.url),
    get("username"),
    get("password") || text(details.password),
    otp,
    notes(text(details.notesPlain), extra),
    list(overview.tags).map(text).filter(Boolean),
  );
};

const portable = (item: Fields): Fields => {
  const login = item.content;
  if (login._tag !== "Login" || !login.authenticator) return item;
  const { website, username, password, otp } = login;
  if (!username && !password && !otp)
    return {
      ...item,
      content: Note.make({}),
      notes: notes(item.notes, website, "The verification key is on the original phone."),
    };
  return { ...item, content: Login.make({ website, username, password, otp }) };
};

const imported = (item: Fields): Fields => ({
  ...portable(item),
  policy: {
    credentials: item.policy?.credentials === "Never" ? "Never" : "Ask",
    factors: item.policy?.factors === "Never" ? "Never" : "Ask",
  },
});

const rows_from_json = (source: string) =>
  Effect.gen(function* () {
    const data = record(
      yield* decode(Schema.fromJsonString(Schema.Unknown), source, malformed().message),
    );
    if (data.encrypted)
      return yield* invalid("Choose an unencrypted export. Passwords reads it on this device.");
    if (data.format === "artisan-passwords-export-v1") {
      const vault = yield* decode(Vault, data.vault, "This Artisan export is damaged.");
      return vault.entries
        .filter((item) => item.trashed === null)
        .map((item) => imported(item.fields));
    }
    if (Array.isArray(data.items)) return yield* Effect.forEach(list(data.items), bitwarden);
    if (Array.isArray(data.accounts)) {
      const rows = list(data.accounts)
        .flatMap((account) => list(record(account).vaults))
        .flatMap((vault) => list(record(vault).items));
      return yield* Effect.forEach(rows, one_password);
    }
    return yield* Effect.fail(malformed());
  });

export const import_items = (bytes: Uint8Array, existing: readonly Fields[] = []) =>
  Effect.gen(function* () {
    if (bytes.length > 32_000_000) return yield* invalid("Choose an export smaller than 32 MB.");
    const source = yield* Effect.try({
      try: () => {
        const zip = bytes[0] === 80 && bytes[1] === 75;
        const content = zip
          ? unzip(bytes, {
              filter: (file) => file.name === "export.data" && file.originalSize <= 32000000,
            })["export.data"]
          : bytes;
        return content ? new TextDecoder("utf-8", { fatal: true }).decode(content) : "";
      },
      catch: malformed,
    });
    const rows = yield* source.trimStart().startsWith("{")
      ? rows_from_json(source)
      : rows_from_csv(source);
    const key = (original: Fields) => {
      const item = portable(original);
      return JSON.stringify([item.title, item.content, item.notes, item.tags, item.attachments]);
    };
    const known = new Set(existing.map(key));
    const added: Fields[] = [];
    let skipped = 0;
    for (const item of rows) {
      const reference = key(item);
      if (valid_content(item.content) || (item.content._tag === "Note" && !item.notes)) {
        skipped++;
        continue;
      }
      if (!known.has(reference)) added.push(item);
      known.add(reference);
    }
    return { added, skipped, duplicates: rows.length - added.length - skipped };
  });

export const review_import = (
  entries: readonly Entry[],
  parsed: {
    readonly added: readonly Fields[];
    readonly skipped: number;
    readonly duplicates: number;
  },
) => {
  const variables = new Map(
    entries.flatMap(({ id, fields: { content }, trashed }) =>
      trashed === null && content._tag === "Secret"
        ? [[variable_key(content), { id, content }] as const]
        : [],
    ),
  );
  const added: Fields[] = [];
  const rotations: Rotation[] = [];
  let duplicates = parsed.duplicates;
  for (const item of parsed.added) {
    const secret = item.content;
    if (secret._tag !== "Secret") {
      added.push(item);
      continue;
    }
    const previous = variables.get(variable_key(secret));
    if (!previous) {
      added.push(item);
      continue;
    }
    if (previous.content.value === secret.value) {
      duplicates++;
      continue;
    }
    rotations.push({ id: previous.id, previous: previous.content.value, secret });
  }
  return { added, rotations, duplicates, skipped: parsed.skipped };
};

export const export_vault = (vault: Vault) => {
  const entries = vault.entries.map((entry) => ({
    ...entry,
    fields: portable(entry.fields),
    history: entry.history.map((version) => ({ ...version, fields: portable(version.fields) })),
  }));
  const copy: Vault = { name: vault.name, entries, activity: [], grants: [], browsers: [] };
  return JSON.stringify({ format: "artisan-passwords-export-v1", vault: copy }, null, 2);
};
