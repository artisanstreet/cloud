import { Data, Match, Option } from "effect";
import type {
  Allowance,
  Connection,
  DeletionStatusResp,
  MachineInfo,
  MeResp,
  OauthProvider,
  Passkey,
  RelayQuotaResp,
  SessionInfo,
  SignInKind,
  SignInMethodsResp,
  Subscription,
} from "@artisanstreet/core-client";

export type Provider = OauthProvider;
export type Kind = SignInKind;

export interface Snapshot {
  readonly me: MeResp;
  readonly quota: RelayQuotaResp;
  readonly methods: SignInMethodsResp;
  readonly passkeys: ReadonlyArray<Passkey>;
  readonly sessions: ReadonlyArray<SessionInfo>;
  readonly machines: ReadonlyArray<MachineInfo>;
  readonly connections: ReadonlyArray<Connection>;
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
  | "apps"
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
  RenameComputer: { readonly id: string };
  RemoveComputer: { readonly id: string };
  DisconnectApp: { readonly id: string };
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

export const connection_detail = (connection: Connection, now: number): string =>
  Option.match(Option.fromNullishOr(connection.last_used_at), {
    onNone: () => `Connected ${format_day(connection.created_at)}`,
    onSome: (used) => `Last used ${elapsed(used, now)}`,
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

export const plan_name = (subscription: Subscription): string =>
  Match.value(subscription).pipe(
    Match.discriminatorsExhaustive("kind")({
      free: () => "Free",
      plus: () => "Plus",
      infinite: () => "Infinite",
      staff: () => "Staff",
    }),
  );

const extension_names: Record<Extract<Subscription, { kind: "plus" }>["extensions"][number], string> = {
  adr: "ADR with remote desktop",
};

export const plan_detail = (subscription: Subscription): string =>
  Match.value(subscription).pipe(
    Match.discriminatorsExhaustive("kind")({
      free: () => "The free plan",
      plus: ({ extensions }) =>
        `Includes ${new Intl.ListFormat("en").format(extensions.map((extension) => extension_names[extension]))}`,
      infinite: () => "Includes every Artisan app and remote desktop",
      staff: () => "Includes everything, without limits",
    }),
  );

const byte_units = ["bytes", "KB", "MB", "GB", "TB"] as const;

export const format_bytes = (bytes: number): string => {
  const step = Math.min(byte_units.length - 1, Math.floor(Math.log2(Math.max(1, bytes)) / 10));
  const amount = new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(bytes / 1024 ** step);
  return `${amount} ${byte_units[step]}`;
};

export const allowance_label = (allowance: Allowance): { readonly shown: string; readonly spoken: string } =>
  Match.value(allowance).pipe(
    Match.discriminatorsExhaustive("kind")({
      limited: ({ bytes }) => ({ shown: format_bytes(bytes), spoken: `${format_bytes(bytes)} a month` }),
      unlimited: () => ({ shown: "∞", spoken: "Unlimited" }),
    }),
  );

export const usage_detail = (quota: RelayQuotaResp): string =>
  `${format_bytes(quota.bytes_used)} used this month, resets ${format_day(quota.resets_at)}`;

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
