import { Data, Option } from "effect";
import type {
  DeletionStatusResp,
  MachineInfo,
  MeResp,
  OauthProvider,
  Passkey,
  SessionInfo,
  SignInKind,
  SignInMethodsResp,
} from "@artisanstreet/core-client";

export type Provider = OauthProvider;
export type Kind = SignInKind;

export interface Snapshot {
  readonly me: MeResp;
  readonly methods: SignInMethodsResp;
  readonly passkeys: ReadonlyArray<Passkey>;
  readonly sessions: ReadonlyArray<SessionInfo>;
  readonly machines: ReadonlyArray<MachineInfo>;
  readonly deletion: DeletionStatusResp;
}

export type Settings = Data.TaggedEnum<{
  Loading: {};
  Ready: { readonly snapshot: Snapshot };
  Failed: { readonly message: string };
}>;

export const Settings = Data.taggedEnum<Settings>();

export type Section =
  | "account"
  | "sessions"
  | "computers"
  | "methods"
  | "passkeys"
  | "security"
  | "danger";

export interface Enrollment {
  readonly otpauth_url: string;
  readonly recovery_codes: ReadonlyArray<string>;
  readonly qr: ReadonlyArray<ReadonlyArray<boolean>>;
}

export type Asking = Data.TaggedEnum<{
  Nothing: {};
  Enroll: { readonly enrollment: Enrollment };
  RemoveComputer: { readonly id: string };
  RemoveMethod: { readonly kind: Kind };
  AddPasskey: {};
  RemovePasskey: { readonly id: string };
  TurnOffTwoStep: {};
  Delete: {};
}>;

export const Asking = Data.taggedEnum<Asking>();

export type Notice = Data.TaggedEnum<{
  Done: { readonly section: Section; readonly message: string };
  Failed: { readonly section: Section; readonly message: string };
}>;

export const Notice = Data.taggedEnum<Notice>();

export const notice_in = (section: Section) => (notice: Option.Option<Notice>) =>
  Option.filter(notice, (found) => found.section === section);

export const kind_names: Record<Kind, string> = {
  email: "Email",
  google: "Google",
  github: "GitHub",
};

const kinds: ReadonlyArray<Kind> = ["email", "google", "github"];

export type MethodRow = Data.TaggedEnum<{
  Linked: { readonly kind: Kind; readonly since: string; readonly removable: boolean };
  Unlinked: { readonly kind: Kind };
  Retired: { readonly kind: "email" };
}>;

export const MethodRow = Data.taggedEnum<MethodRow>();

export const credentials_of = (methods: SignInMethodsResp, passkeys: Snapshot["passkeys"]) => {
  const email_linked = methods.methods.some((method) => method.kind === "email");
  const legacy = passkeys.length === 0 && (methods.legacy_email ?? email_linked);
  const linked = methods.methods.filter((method) => method.kind !== "email" || legacy);
  const removable = linked.length + passkeys.length > 1;
  const rows = kinds.map((kind): MethodRow =>
    Option.match(Option.fromNullishOr(linked.find((method) => method.kind === kind)), {
      onNone: () =>
        kind === "email" && !legacy ? MethodRow.Retired({ kind }) : MethodRow.Unlinked({ kind }),
      onSome: (method) => MethodRow.Linked({ kind, since: method.created_at, removable }),
    }),
  );
  return { rows, legacy, removable };
};

export const live_sessions = (sessions: Snapshot["sessions"], now: number): Snapshot["sessions"] =>
  sessions
    .filter((session) => session.revoked_at === null && Date.parse(session.expires_at) > now)
    .toSorted(
      (a, b) =>
        Number(b.is_current) - Number(a.is_current) ||
        Date.parse(b.created_at) - Date.parse(a.created_at),
    );

export const session_title = (session: SessionInfo): string => {
  const browser = session.browser || "Browser";
  const device = session.device || session.device_name.trim();
  const location =
    session.country_code && /^[A-Z]{2}$/.test(session.country_code)
      ? ` ${String.fromCodePoint(...Array.from(session.country_code, (letter) => 127397 + letter.charCodeAt(0)))}`
      : "";
  return `${browser}${device ? ` on ${device}` : ""}${location}`;
};

const elapsed = (seen: string, now: number): string => {
  const seconds = Math.max(0, Math.floor((now - Date.parse(seen)) / 1000));
  const units = [
    { seconds: 31_536_000, unit: "year" },
    { seconds: 2_592_000, unit: "month" },
    { seconds: 86_400, unit: "day" },
    { seconds: 3_600, unit: "hour" },
    { seconds: 60, unit: "minute" },
  ] as const;
  return Option.match(Option.fromNullishOr(units.find((item) => seconds >= item.seconds)), {
    onNone: () => "just now",
    onSome: (selected) =>
      new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(
        -Math.floor(seconds / selected.seconds),
        selected.unit,
      ),
  });
};

export const session_detail = (session: SessionInfo, now: number): string =>
  Option.match(Option.fromNullishOr(session.last_seen_at), {
    onNone: () => `Signed in ${format_day(session.created_at)}`,
    onSome: (seen) => `Active ${elapsed(seen, now)}`,
  });

export const live_machines = (machines: Snapshot["machines"]): Snapshot["machines"] =>
  machines
    .filter((machine) => machine.revoked_at === null)
    .toSorted((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

export const machine_detail = (machine: MachineInfo, now: number): string =>
  Option.match(Option.fromNullishOr(machine.last_seen_at), {
    onNone: () => `Added ${format_day(machine.created_at)}`,
    onSome: (seen) => `Last seen ${elapsed(seen, now)}`,
  });

export type Deletion = Data.TaggedEnum<{
  None: {};
  Scheduled: { readonly purge_after: string };
}>;

export const Deletion = Data.taggedEnum<Deletion>();

export const deletion_of = (resp: DeletionStatusResp): Deletion =>
  resp.status === "pending" && resp.purge_after !== null
    ? Deletion.Scheduled({ purge_after: resp.purge_after })
    : Deletion.None();

const provider_names: Record<Provider, string> = { google: "Google", github: "GitHub" };

const provider_from = (raw: string | null): Option.Option<Provider> =>
  Option.fromNullishOr(raw).pipe(
    Option.filter((value): value is Provider => value === "google" || value === "github"),
  );

export const link_notice_of = (url: URL): Option.Option<Notice> =>
  Option.orElse(
    provider_from(url.searchParams.get("linked")).pipe(
      Option.map((provider) =>
        Notice.Done({
          section: "methods",
          message: `${provider_names[provider]} is linked. You can sign in with it now.`,
        }),
      ),
    ),
    () =>
      provider_from(url.searchParams.get("provider")).pipe(
        Option.filter(() => url.searchParams.get("link_problem") === "elsewhere"),
        Option.map((provider) =>
          Notice.Failed({
            section: "methods",
            message: `That ${provider_names[provider]} account already signs in to another Artisan account.`,
          }),
        ),
      ),
  );

export const format_day = (iso: string): string =>
  new Intl.DateTimeFormat("en", { dateStyle: "long" }).format(new Date(iso));
