import {
  Change,
  Crypto,
  Login,
  fields,
  matching,
  member_role,
  origin,
} from "@artisanstreet/passwords";
import { trusted, type Local, type Session } from "@artisanstreet/passwords/session";
import type { Submission, Target } from "./protocol.ts";

export const website = (url: string) => {
  const site = origin(url);
  if (!site?.startsWith("https://")) return null;
  const { host, hostname } = new URL(site);
  return /(^|\.)artisan\.st\.?$/i.test(hostname) || hostname.length > 253 || host.length > 256
    ? null
    : site;
};

export const private_vaults = (session: Session) =>
  session.vaults.filter(
    ({ packet: { access } }) =>
      access.members.length === 1 && member_role(access, session.user.profile.id) === "Owner",
  );

export const destination = (session: Session, preferred: string | null) => {
  const choices = private_vaults(session);
  if (preferred) return choices.find((item) => item.packet.access.vault === preferred);
  return choices.find((item) => item.vault.name === "Personal") ?? choices[0];
};

export const same_target = (a: Target, b: Target) =>
  a.vault === b.vault && a.entry === b.entry && a.stamp === b.stamp;

const target = (local: Local, entry: string | null): Target => ({
  vault: local.packet.access.vault,
  stamp: Crypto.digest(local.packet.signature),
  entry,
});

export const proposal = (
  session: Session,
  preferred: string | null,
  site: string,
  submission: Submission,
) => {
  if (website(site) !== site) return null;
  const { password, previous } = submission;
  const username = submission.username.trim();
  if ((!username && !previous) || !password.trim() || previous === password) return null;
  const accounts = session.vaults.flatMap((local) =>
    trusted(session, local)
      ? matching(local.vault.entries, site).flatMap((entry) => {
          const login = entry.fields.content;
          if (login._tag !== "Login") return [];
          if (
            username &&
            login.username.trim().toLowerCase() !== username.toLowerCase() &&
            (login.username.trim() || login.password !== password)
          )
            return [];
          if (!username && login.password !== previous) return [];
          return [{ local, entry, login }];
        })
      : [],
  );
  const existing = accounts[0];
  if (existing) {
    const { local, entry, login } = existing;
    const role = member_role(local.packet.access, session.user.profile.id);
    if (
      accounts.length !== 1 ||
      (role !== "Owner" && role !== "Editor") ||
      login.password === password ||
      (previous && login.password !== previous) ||
      (username && login.username.trim() !== username)
    )
      return null;
    return {
      target: target(local, entry.id),
      username: login.username,
      name: local.vault.name,
      shared: local.packet.access.members.length > 1,
      change: Change.Edit({
        id: entry.id,
        fields: { ...entry.fields, content: Login.make({ ...login, password }) },
      }),
    };
  }
  if (previous || !username) return null;
  const local = destination(session, preferred);
  if (!local) return null;
  return {
    target: target(local, null),
    username,
    name: local.vault.name,
    shared: false,
    change: Change.Add({
      fields: [
        fields(new URL(site).host, Login.make({ username, password, website: site, otp: null })),
      ],
    }),
  };
};
