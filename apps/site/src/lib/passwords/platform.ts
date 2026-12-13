import type { Operation, Entry } from "@artisanstreet/passwords";
import type { Api } from "@artisanstreet/passwords/api";

export interface Browser {
  readonly page: Operation<string | null>;
  readonly expand: Operation<void>;
  readonly fill: (page: string, entry: Entry, action: "login" | "factor") => Operation<void>;
}

export interface Biometric {
  readonly supported: Operation<boolean>;
  readonly enrolled: Operation<boolean>;
  readonly store: (value: string) => Operation<void>;
  readonly unlock: Operation<string>;
  readonly remove: Operation<void>;
}

export interface Platform {
  readonly api: Api;
  readonly site: string;
  readonly clear_request: () => void;
  readonly label: string;
  readonly account: boolean;
  readonly popup?: Browser;
  readonly biometric?: Biometric;
  readonly link: (url: string) => Operation<void>;
}
