import type { CodeValue, Key } from "@artisanstreet/passwords/codes";
import type { Otp } from "@artisanstreet/passwords";
import type { Session } from "@artisanstreet/passwords/session";
import type { Crypto, Operation, Entry, Content } from "@artisanstreet/passwords";
import type { Api } from "@artisanstreet/passwords/api";

export interface SiteFields {
  readonly signup: boolean;
  readonly identity: boolean;
  readonly card: boolean;
}

export interface Browser {
  readonly inspect: (page: string) => Operation<SiteFields | null>;
  readonly details: (page: string, content: Content) => Operation<void>;
  readonly page: Operation<string | null>;
  readonly reference: (site: string) => Operation<string | null>;
  readonly sync: Operation<void>;
  readonly expand: Operation<void>;
  readonly fill: (
    page: string,
    entry: Entry,
    action: "login" | "factor",
    code?: CodeValue,
  ) => Operation<void>;
}

export interface Biometric {
  readonly supported: Operation<boolean>;
  readonly enrolled: Operation<boolean>;
  readonly store: (value: string) => Operation<void>;
  readonly unlock: Operation<string>;
  readonly remove: Operation<void>;
}

import type { Consent, Scope, Ticket } from "@artisanstreet/passwords/agent";
import type { Request } from "@artisanstreet/passwords/exchange";

export interface Agents {
  readonly list: Operation<readonly Ticket[]>;
  readonly disconnect: (device: string) => Operation<void>;
  readonly remove: (id: string) => Operation<void>;
  readonly fill: (
    request: Request,
    selection: Omit<Scope, "tab">,
    consent: Consent,
    code?: CodeValue,
  ) => Operation<{ ticket: Ticket | null; prior: Ticket | null }>;
}

export interface Memory {
  readonly open: (lock: Crypto.Lock) => Operation<Crypto.Identity | null>;
  readonly retain: (session: Session, last_input: number) => Operation<void>;
  readonly clear: () => void;
  readonly observe: (close: () => void, activity: (time: number) => void) => () => void;
}

export interface SuggestionSettings {
  readonly enabled: boolean;
  readonly notify: boolean;
  readonly excluded: readonly string[];
  readonly vault: string | null;
  readonly offered: boolean;
  readonly sync_access: boolean;
}

export interface SaveOffer {
  readonly id: string;
  readonly origin: string;
  readonly username: string;
  readonly vault: string;
  readonly update: boolean;
  readonly shared: boolean;
  readonly expires: number;
}

export interface Suggestions {
  readonly clear_device: Operation<void>;
  readonly settings: (user: Crypto.Identity) => Operation<SuggestionSettings>;
  readonly configure: (
    user: Crypto.Identity,
    settings: SuggestionSettings,
  ) => Operation<SuggestionSettings>;
  readonly private_vaults: (session: Session) => readonly { id: string; name: string }[];
  readonly review: (session: Session) => Operation<SaveOffer | null>;
  readonly decide: (id: string, action: "save" | "dismiss" | "never") => Operation<string>;
  readonly open_settings: Operation<void>;
  readonly restore_access: Operation<void>;
  readonly observe: (refresh: (changed: boolean) => void) => () => void;
}

export interface Passkeys {
  readonly start: (site: string) => Operation<void>;
  readonly request: (id: number) => Operation<import("@artisanstreet/passwords/passkey").Ceremony>;
  readonly finish: (id: number, response: string | null) => Operation<void>;
  readonly cancel: Operation<void>;
}

export type Application = {
  name: string;
  package: string;
  certificate: string;
  action: "login" | "factor";
};
export interface Codes {
  readonly has: (key: Key) => Operation<boolean>;
  readonly create: (key: Key, site: string, otp: Otp) => Operation<CodeValue>;
  readonly use: (key: Key, site: string, remote?: boolean) => Operation<CodeValue>;
  readonly remove: (key: Key) => Operation<void>;
  readonly clear: Operation<void>;
}
export interface Device {
  readonly codes?: Codes;
  readonly label: string;
  readonly theme: (dark: boolean) => Operation<void>;
  readonly context: Operation<{ test: boolean; application?: Application | undefined }>;
  readonly biometric: Biometric;
  readonly factor: {
    readonly store: (value: string) => Operation<void>;
    readonly unlock: (disabling: boolean) => Operation<string>;
    readonly remove: Operation<void>;
  };
  readonly link: (url: string) => Operation<void>;
  readonly copy: (value: string) => Operation<void>;
  readonly download: (name: string, file: Blob) => Operation<void>;
  readonly autofill: Operation<void>;
  readonly cancel: Operation<void>;
  readonly fill: (
    login: import("@artisanstreet/passwords").Login,
    code: string | null,
  ) => Operation<void>;
}

export interface Platform {
  readonly suggestions?: Suggestions;
  readonly device?: Device;
  readonly passkeys?: Passkeys;
  readonly agents?: Agents;
  readonly memory?: Memory;
  readonly api: Api;
  readonly site: string;
  readonly clear_authorization?: () => void;
  readonly clear_request: () => void;
  readonly label: string;
  readonly account: boolean;
  readonly archive?: string;
  readonly installer?: Operation<void> | null;
  readonly toolkit?: string;
  readonly popup?: Browser;
  readonly biometric?: Biometric;
  readonly link: (url: string) => Operation<void>;
}
