import type { Vault } from "./model.ts";

export type Finding = {
  readonly vault: string;
  readonly id: string;
  readonly title: string;
  readonly detail: string;
};

const account = (site: string, username: string) => JSON.stringify([site.toLowerCase(), username]);

export const report = (
  sources: readonly { readonly id: string; readonly vault: Pick<Vault, "name" | "entries"> }[],
) => {
  const passwords = new Map<string, Finding[]>();
  const short: Finding[] = [];
  const factors: Finding[] = [];
  const passkeys = new Set<string>();
  for (const { vault } of sources) {
    for (const {
      fields: { content },
      trashed,
    } of vault.entries) {
      if (trashed === null && content._tag === "Passkey" && content.username)
        passkeys.add(account(content.rp, content.username));
    }
  }
  for (const { id, vault } of sources) {
    for (const entry of vault.entries) {
      const login = entry.fields.content;
      if (entry.trashed !== null || login._tag !== "Login" || !login.password) continue;
      const finding = {
        vault: id,
        id: entry.id,
        title: entry.fields.title,
        detail: [vault.name, login.username].filter(Boolean).join(" · "),
      };
      const group = passwords.get(login.password) ?? [];
      group.push(finding);
      passwords.set(login.password, group);
      if (Array.from(login.password).length < 15) short.push(finding);
      if (login.otp || login.authenticator) continue;
      const host = URL.parse(login.website)?.hostname;
      if (!host || !passkeys.has(account(host, login.username))) factors.push(finding);
    }
  }
  const repeated = Array.from(passwords.values())
    .filter((group) => group.length > 1)
    .flat();
  return { repeated, short, factors };
};
