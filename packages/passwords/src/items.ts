import { Data, Effect, Option, Schema } from "effect";
import { id } from "./crypto.ts";
import { decode, denied, invalid } from "./error.ts";
import {
  type Content,
  type Entry,
  type Fields,
  type Secret,
  type Access,
  type Grant,
  type BrowserGrant,
  Vault,
  member_role,
} from "./model.ts";

export const origin = (input: string) => {
  const url = URL.parse(input);
  if (!url || url.username || url.password) return null;
  if (url.protocol === "https:") return url.origin;
  if (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    return url.origin;
  return null;
};

export const website = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const normalized = /^[\w+.-]+:\/\//.test(trimmed) ? trimmed : "https://" + trimmed;
  const url = URL.parse(normalized);
  return url && origin(normalized) ? url.href : null;
};

export const matching = (entries: readonly Entry[], page: string) => {
  const target = origin(page);
  return target === null
    ? []
    : entries.filter(
        ({ trashed, fields: { content } }) =>
          trashed === null && content._tag === "Login" && origin(content.website) === target,
      );
};

export const variable_name = /^[A-Za-z_][A-Za-z_0-9]*$/;
export const variable_key = (secret: Secret) =>
  JSON.stringify([secret.project, secret.environment, secret.variable]);
export const environment_id = (value: string) => /^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,127}$/.test(value);
export const valid_content = (content: Content) => {
  switch (content._tag) {
    case "Login":
      if (content.otp && content.authenticator) return "Choose where to keep the verification key.";
      if (!content.username && !content.password && !content.otp && !content.authenticator)
        return "Enter a username, password or verification code setup key.";
      if (content.website && !origin(content.website))
        return "Use an HTTPS website or a local development address.";
      return null;
    case "Secret":
      if (!variable_name.test(content.variable)) return "Enter a valid environment variable name.";
      if (![content.project, content.environment].every(environment_id))
        return "Use a project and environment name without path separators.";
      if (content.value.includes("\0")) return "Environment values can’t contain null bytes.";
      if (
        content.format === "json" &&
        Option.isNone(Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json))(content.value))
      )
        return "Enter valid JSON.";
      return null;
    case "Card":
      return content.number.trim() ? null : "Enter a card number.";
    case "Passkey":
    case "Note":
    case "Identity":
      return null;
  }
};

export const validate_vault = (input: unknown) =>
  Effect.gen(function* () {
    const vault = yield* decode(Vault, input, "Check the item fields, names and attachment sizes.");
    const ids = new Set<string>();
    const variables = new Set<string>();
    for (const entry of vault.entries) {
      if (ids.has(entry.id)) return yield* invalid("This vault contains a duplicate item.");
      ids.add(entry.id);
      const { content } = entry.fields;
      const error = valid_content(content);
      if (error) return yield* invalid(error);
      if (content._tag !== "Secret" || entry.trashed !== null) continue;
      const name = variable_key(content);
      if (variables.has(name))
        return yield* invalid("That variable already exists in this environment.");
      variables.add(name);
    }
    const grants = vault.browsers ?? [];
    if (
      new Set(grants.map((g) => g.id)).size !== grants.length ||
      grants.some((g) => !ids.has(g.entry) || origin(g.site) !== g.site)
    )
      return yield* invalid("This vault has invalid browser approvals.");
    return vault;
  });

export const new_entry = (fields: Fields, now: number) =>
  Effect.map(id, (id): Entry => ({
    id,
    fields,
    created: now,
    updated: now,
    trashed: null,
    favorite: false,
    history: [],
  }));

export const replace = (entry: Entry, fields: Fields, now: number): Entry => ({
  ...entry,
  fields,
  updated: now,
  history: [{ fields: entry.fields, at: entry.updated }, ...entry.history].slice(0, 20),
});

export type Rotation = { readonly id: string; readonly previous: string; readonly secret: Secret };

export type Change = Data.TaggedEnum<{
  Browser: { readonly grant: BrowserGrant; readonly action: string; readonly subject: string };
  EndBrowser: { readonly id: string; readonly action: string; readonly subject: string };
  RevokeAgents: {};
  Grants: { readonly grants: readonly Grant[]; readonly action: string; readonly subject: string };
  Add: { readonly fields: readonly Fields[] };
  Import: { readonly added: readonly Fields[]; readonly rotations: readonly Rotation[] };
  Receive: { readonly fields: Fields; readonly favorite: boolean; readonly moved: boolean };
  Move: { readonly id: string };
  Edit: { readonly id: string; readonly fields: Fields };
  Favorite: { readonly id: string };
  Trash: { readonly id: string };
  Restore: { readonly id: string };
  Purge: { readonly id: string };
  Rename: { readonly name: string };
  Audit: { readonly action: string; readonly subject: string };
}>;
export const Change = Data.taggedEnum<Change>();

export const change_vault = (
  vault: Vault,
  access: Access,
  actor: string,
  at: number,
  change: Change,
) =>
  Effect.gen(function* () {
    const role = member_role(access, actor);
    if (!role || role === "Viewer")
      return yield* denied("You have read-only access to this vault.");
    const record = (updated: Vault, action: string, subject: string) =>
      validate_vault({
        ...updated,
        activity: [{ at, actor, action, subject }, ...updated.activity].slice(0, 500),
      });
    switch (change._tag) {
      case "Add": {
        if (change.fields.length === 0) return yield* invalid("There are no new items to add.");
        const added = yield* Effect.forEach(change.fields, (fields) => new_entry(fields, at));
        return yield* record(
          { ...vault, entries: [...vault.entries, ...added] },
          "Added",
          added.length === 1 ? added[0]!.fields.title : String(added.length) + " items",
        );
      }
      case "Import": {
        const updates = new Map(change.rotations.map((rotation) => [rotation.id, rotation]));
        const count = updates.size + change.added.length;
        if (!count || updates.size !== change.rotations.length)
          return yield* invalid("Review the import again.");
        const entries = vault.entries.map((entry) => {
          const { content } = entry.fields;
          const update = updates.get(entry.id);
          if (
            !update ||
            entry.trashed !== null ||
            content._tag !== "Secret" ||
            variable_key(content) !== variable_key(update.secret) ||
            content.value !== update.previous ||
            content.value === update.secret.value
          )
            return entry;
          updates.delete(entry.id);
          return replace(entry, { ...entry.fields, content: update.secret }, at);
        });
        if (updates.size)
          return yield* invalid("A project variable changed. Review the import again.");
        const added = yield* Effect.forEach(change.added, (fields) => new_entry(fields, at));
        return yield* record(
          { ...vault, entries: [...entries, ...added] },
          "Imported",
          String(count) + (count === 1 ? " item" : " items"),
        );
      }
      case "Receive": {
        const entry = { ...(yield* new_entry(change.fields, at)), favorite: change.favorite };
        return yield* record(
          { ...vault, entries: [...vault.entries, entry] },
          change.moved ? "Moved in" : "Copied in",
          change.fields.title,
        );
      }
      case "Rename":
        if (role !== "Owner") return yield* denied("Only the owner can rename this vault.");
        return yield* record({ ...vault, name: change.name.trim() }, "Renamed vault", change.name);
      case "Browser": {
        const grant = change.grant;
        if (grant.actor !== actor || grant.expires <= at || grant.expires > at + 900000)
          return yield* denied("Review this agent session again.");
        const others = (vault.browsers ?? []).filter(
          (item) => item.expires > at && item.id !== grant.id,
        );
        if (others.length >= 64) return yield* denied("Revoke an existing browser session first.");
        return yield* record(
          { ...vault, browsers: [...others, grant] },
          change.action,
          change.subject,
        );
      }
      case "EndBrowser": {
        const grant = vault.browsers?.find((item) => item.id === change.id);
        if (!grant || (grant.actor !== actor && role !== "Owner"))
          return yield* denied("Only the owner or the approver can end this session.");
        const browsers =
          vault.browsers?.filter((item) => item.id !== change.id && item.expires > at) ?? [];
        return yield* record({ ...vault, browsers }, change.action, change.subject);
      }
      case "RevokeAgents": {
        const browsers =
          role === "Owner"
            ? []
            : (vault.browsers ?? []).filter((item) => item.actor !== actor && item.expires > at);
        const grants = role === "Owner" ? [] : vault.grants;
        return yield* record({ ...vault, browsers, grants }, "Revoked agent access", vault.name);
      }
      case "Grants":
        if (role !== "Owner") return yield* denied("Only the owner can approve project access.");
        return yield* record({ ...vault, grants: change.grants }, change.action, change.subject);
      case "Audit":
        return yield* record(vault, change.action, change.subject);
      default: {
        const current = vault.entries.find((item) => item.id === change.id);
        if (!current) return yield* invalid("That item no longer exists.");
        const update = (edit: Entry | null, action: string) =>
          record(
            {
              ...vault,
              browsers: (vault.browsers ?? []).filter(
                (item) =>
                  item.expires > at && (item.entry !== current.id || change._tag === "Favorite"),
              ),
              entries: vault.entries.flatMap((item) =>
                item.id !== current.id ? [item] : edit ? [edit] : [],
              ),
            },
            action,
            current.fields.title,
          );
        if (current.trashed !== null) {
          if (change._tag === "Restore")
            return yield* update({ ...current, trashed: null }, "Restored");
          if (change._tag === "Purge") return yield* update(null, "Deleted permanently");
          return yield* invalid("Restore this item before editing it.");
        }
        switch (change._tag) {
          case "Edit":
            return yield* update(replace(current, change.fields, at), "Edited");
          case "Favorite":
            return yield* update(
              { ...current, favorite: !current.favorite },
              current.favorite ? "Unfavorited" : "Favorited",
            );
          case "Move":
            return yield* update({ ...current, trashed: at }, "Moved to another vault");
          case "Trash":
            return yield* update({ ...current, trashed: at }, "Moved to Trash");
          default:
            return yield* invalid("Move this item to Trash first.");
        }
      }
    }
  });

export const description = (content: Content) => {
  switch (content._tag) {
    case "Login":
      return (
        [content.username, URL.parse(content.website)?.host].filter(Boolean).join(" · ") || "Login"
      );
    case "Card":
      return "•••• " + content.number.replace(/\D/g, "").slice(-4);
    case "Identity":
      return content.email || content.name;
    case "Note":
      return "Secure note";
    case "Secret":
      return content.project + " · " + content.environment;
    case "Passkey":
      return content.username + " · " + content.rp;
  }
};

export const search = (entries: readonly Entry[], query: string) => {
  const terms = query.trim().toLowerCase().split(/\s+/);
  return entries
    .filter(({ fields }) => {
      const text = [fields.title, ...fields.tags, fields.content._tag, description(fields.content)]
        .join(" ")
        .toLowerCase();
      return terms.every((term) => text.includes(term));
    })
    .sort(
      (a, b) =>
        Number(b.favorite) - Number(a.favorite) || a.fields.title.localeCompare(b.fields.title),
    );
};
