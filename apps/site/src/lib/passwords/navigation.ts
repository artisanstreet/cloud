import { Data } from "effect";
import type { Content } from "@artisanstreet/passwords";

export const categories = [
  ["All items", "list-details"],
  ["Favorites", "sparkles"],
  ["Logins", "key"],
  ["Passkeys", "shield-lock"],
  ["Cards", "archive"],
  ["Identities", "user"],
  ["Secure notes", "file-text"],
  ["Project secrets", "folder-code"],
  ["Trash", "trash"],
] as const;
export const sections = [
  ["Vaults", "folder"],
  ["People & agents", "bot-id"],
  ["Security", "shield-lock"],
  ["Activity", "device-laptop"],
  ["Import & export", "download"],
  ["Settings", "settings"],
] as const;
export type Category = (typeof categories)[number][0] | "This website";
export type Section = (typeof sections)[number][0];
export const kinds = {
  Login: "Login",
  Passkey: "Passkey",
  Identity: "Identity",
  Note: "Secure note",
  Card: "Card",
  Secret: "Project secret",
} as const;
export type Kind = Content["_tag"];
export const icons: Record<Kind, string> = {
  Login: "key",
  Passkey: "shield-lock",
  Identity: "user",
  Note: "file-text",
  Card: "archive",
  Secret: "folder-code",
};
export const filter: Partial<Record<Category, Kind>> = {
  Logins: "Login",
  Passkeys: "Passkey",
  Identities: "Identity",
  "Secure notes": "Note",
  Cards: "Card",
  "Project secrets": "Secret",
};

export type Page = Data.TaggedEnum<{
  List: {};
  Section: { name: Section };
  Item: { id: string; via?: "Security" | undefined };
  Form: { kind: Kind; id: string | null; via?: "Security" | undefined };
  NewVault: {};
  Editor: {};
  Request: { reference: string };
}>;
export const Page = Data.taggedEnum<Page>();

export const title = (page: Page, category: Category) =>
  Page.$match(page, {
    List: () => category,
    Section: ({ name }) => name,
    Item: () => "Item details",
    Form: ({ kind, id }) => (id ? "Edit " : "New ") + kinds[kind].toLowerCase(),
    NewVault: () => "New vault",
    Editor: () => "Artisan Editor",
    Request: () => "Approve request",
  });
