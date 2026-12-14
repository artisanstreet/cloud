import { Effect } from "effect";
import type { Api } from "./api.ts";
import { denied, integrity, invalid } from "./error.ts";
import { Change } from "./items.ts";
import { member_role, permission, type Policy, type Entry } from "./model.ts";
import {
  changed,
  edit,
  find_vault,
  head,
  replace_vault,
  trusted,
  type Local,
  type Session,
} from "./session.ts";

export type Mode = "move" | "copy";

const writable = (session: Session, local: Local) => {
  const role = member_role(local.packet.access, session.user.profile.id);
  return trusted(session, local) && (role === "Owner" || role === "Editor");
};

export const destinations = (session: Session, source: string) =>
  session.vaults.filter((v) => v.packet.access.vault !== source && writable(session, v));

const rights = (policy: Policy, entry: Entry) => ({
  credentials: permission(policy, entry, "credentials"),
  factors: permission(policy, entry, "factors"),
});

const publish = (session: Session, remote: Api, source: Local, target: Local) =>
  Effect.gen(function* () {
    const link = session.preferences.connection;
    if (!link) {
      if (source.base || target.base)
        return yield* denied("Reconnect before transferring items between synced vaults.");
      return session;
    }
    if (!source.base || !target.base)
      return yield* denied("Sync both vaults before transferring items.");
    const receipt = yield* remote.transfer(
      link,
      { packet: source.packet, previous: source.base.stamp },
      { packet: target.packet, previous: target.base.stamp },
    );
    const first = head(source.packet);
    const second = head(target.packet);
    if (
      receipt.source.id !== first.id ||
      receipt.source.stamp !== first.stamp ||
      receipt.target.id !== second.id ||
      receipt.target.stamp !== second.stamp
    )
      return yield* integrity();
    const next = replace_vault(replace_vault(session, { ...source, base: first }), {
      ...target,
      base: second,
    });
    const status = session.status;
    if (!status) return next;
    const vaults = status.vaults.map((item) =>
      item.id === first.id ? first : item.id === second.id ? second : item,
    );
    return { ...next, status: { ...status, vaults } };
  });

export const transfer = (
  session: Session,
  remote: Api,
  source: string,
  id: string,
  target: string,
  mode: Mode,
  now: number,
) =>
  Effect.gen(function* () {
    const from = find_vault(session, source);
    const to = find_vault(session, target);
    if (!from || !to || from === to || !writable(session, from) || !writable(session, to))
      return yield* denied("Choose two different vaults you can edit.");
    if (session.preferences.connection && (changed(from) || changed(to)))
      return yield* denied("Sync the latest changes in both vaults first.");
    const entry = from.vault.entries.find((item) => item.id === id && item.trashed === null);
    if (!entry) return yield* invalid("Select a current item.");
    const content = entry.fields.content;
    if (content._tag === "Login" && content.authenticator)
      return yield* denied(
        "Phone verification belongs to the original login. Remove it before moving or copying this item.",
      );
    if (
      content._tag === "Passkey" &&
      to.vault.entries.some((item) => {
        const other = item.fields.content;
        return (
          item.trashed === null &&
          other._tag === "Passkey" &&
          other.credential === content.credential &&
          other.rp === content.rp
        );
      })
    )
      return yield* invalid("That vault already contains this passkey.");
    const limited = { ...entry.fields, policy: rights(from.packet.access.policy, entry) };
    const fields = {
      ...limited,
      policy: rights(to.packet.access.policy, { ...entry, fields: limited }),
    };
    const added = yield* edit(
      session,
      target,
      Change.Receive({ fields, favorite: entry.favorite, moved: mode === "move" }),
      now,
    );
    const updated = yield* edit(
      added,
      source,
      mode === "move"
        ? Change.Move({ id })
        : Change.Audit({ action: "Copied to another vault", subject: entry.fields.title }),
      now,
    );
    const received = find_vault(updated, target)!;
    const next = yield* publish(updated, remote, find_vault(updated, source)!, received);
    return { session: next, entry: received.vault.entries.at(-1)!.id };
  });
