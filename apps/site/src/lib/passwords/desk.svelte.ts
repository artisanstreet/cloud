import { Effect, Option, Queue } from "effect";
import {
  Crypto,
  Invalid,
  type Change,
  type Access,
  type Failure,
  type Operation,
  denied,
  invalid,
} from "@artisanstreet/passwords";
import {
  type Account,
  type Connection,
  type Authorization,
  authorization_from,
} from "@artisanstreet/passwords/api";
import {
  type Pending,
  pair,
  receive,
  finish_pair,
  reference_from,
} from "@artisanstreet/passwords/exchange";
import {
  type Session,
  type Snapshot,
  add_vault,
  disconnect,
  initial_session,
  snapshot,
  restore,
  sync,
  find_vault,
  edit,
  trusted,
  changed,
} from "@artisanstreet/passwords/session";
import type { Platform, SiteFields } from "./platform.ts";
import { first_login, waiting_for_approval } from "@artisanstreet/passwords/agent";
import * as Phone from "@artisanstreet/passwords/unlock";
import { copy, read, read_unlock, save_unlock, store, download } from "./storage.ts";
import { Page, type Category } from "./navigation.ts";
import { focus_after } from "./focus.svelte.ts";

const resume_key = "artisan.passwords.approval";

const resume = Effect.try(() => {
  const raw = sessionStorage.getItem(resume_key);
  sessionStorage.removeItem(resume_key);
  if (!raw) return null;
  const [expires, reference] = raw.split(":");
  if (
    !reference ||
    !expires ||
    !Number.isSafeInteger(Number(expires)) ||
    Number(expires) <= Date.now() ||
    Number(expires) > Date.now() + 300000
  )
    return null;
  return reference_from(reference);
}).pipe(Effect.orElseSucceed(() => null));

export interface Announcement {
  readonly id: number;
  readonly text: string;
}

export class Desk {
  readonly platform: Platform;
  readonly selected = $state({ id: "" });
  current = $state.raw<Session | null>(null);
  ceremony = $state.raw<{
    id: number;
    request: import("@artisanstreet/passwords/passkey").Ceremony;
  } | null>(null);
  saved = $state.raw<Snapshot | null>(null);
  deferred = $state<string | null>(null);
  browser_request = $state<string | null>(null);
  tickets = $state.raw<readonly import("@artisanstreet/passwords/agent").Ticket[]>([]);
  device_key = $state.raw<Phone.Local | null>(null);
  phone = $state.raw<import("@artisanstreet/passwords/api").Phone | null>(null);
  incoming = $state.raw<Effect.Success<ReturnType<typeof Phone.inbox>>>(null);
  pending = $state.raw<Pending | null>(null);
  code_request = $state<string | null>(null);
  authorization = $state.raw<Authorization | null>(null);
  account = $state.raw<Account | null>(null);
  application = $state.raw<import("./platform.ts").Application | null>(null);
  ready = $state(false);
  busy = $state(false);
  #error = $state("");
  message = $state("");
  #conflict = $state(false);
  polite = $state.raw<Announcement>({ id: 0, text: "" });
  assertive = $state.raw<Announcement>({ id: 0, text: "" });
  #announcement_seq = 0;
  offline = $state(false);
  website = $state<string | null>(null);
  site_fields = $state.raw<SiteFields | null>(null);
  page = $state.raw<Page>(Page.List());
  category = $state<Category>("All items");
  query = $state("");
  menu = $state(false);
  dark = $state(false);
  now = $state(Date.now());
  biometrics = $state(false);
  enrolled = $state(false);
  last_input = Date.now();
  last_sync = 0;
  retained = 0;
  suggestions_changed = $state(0);
  notice_until = 0;
  generation = 0;
  started = 0;

  constructor(platform: Platform) {
    this.platform = platform;
  }

  get vaults() {
    const session = this.current;
    return session?.vaults.filter((v) => trusted(session, v)) ?? [];
  }

  get vault() {
    return this.vaults.find((v) => v.packet.access.vault === this.selected.id) ?? this.vaults[0];
  }

  get synced() {
    return (
      !!this.current?.preferences.connection && !this.offline && !this.current.vaults.some(changed)
    );
  }

  go = (page: Page) => {
    this.code_request = null;
    this.menu = false;
    if (!this.offline) this.error = "";
    this.message = "";
    this.page = page;
    if (typeof document === "undefined") return;
    const prior = document.activeElement;
    void focus_after(() => {
      const content = document.querySelector<HTMLElement>(".passwords .frame .content");
      content?.scrollTo(0, 0);
      if (!content) return null;
      const active = document.activeElement;
      if (
        active &&
        active !== document.body &&
        active !== document.documentElement &&
        active !== prior &&
        content.contains(active)
      ) {
        return null;
      }
      return content;
    });
  };

  list = (category: Category = this.category) => {
    this.category = category;
    this.query = "";
    this.go(Page.List());
  };

  select = (id: string) => {
    this.selected.id = id;
    this.list(this.platform.popup ? "This website" : "All items");
  };

  get error() {
    return this.#error;
  }

  set error(value: string) {
    this.#error = value;
    if (value) this.announce(value, "assertive");
  }

  get conflict() {
    return this.#conflict;
  }

  set conflict(value: boolean) {
    const was = this.#conflict;
    this.#conflict = value;
    if (value && !was && !this.#error) {
      queueMicrotask(() => {
        if (this.#conflict && !this.#error) {
          this.announce("Review the edits from the other device.", "assertive");
        }
      });
    }
  }

  announce = (text: string, priority: "polite" | "assertive" = "polite") => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const next = { id: ++this.#announcement_seq, text: trimmed };
    if (priority === "assertive") this.assertive = next;
    else this.polite = next;
  };

  notify = (message: string) => {
    this.message = message;
    this.notice_until = Date.now() + 3500;
    this.announce(message, "polite");
  };

  handle = (task: Operation<unknown>) =>
    Effect.gen({ self: this }, function* () {
      if (this.busy) return;
      const generation = this.generation;
      this.started = generation;
      this.busy = true;
      this.message = "";
      this.error = "";
      yield* task.pipe(
        Effect.catch((failure: Failure) =>
          Effect.sync(() => {
            if (this.generation === generation) this.error = failure.message;
          }),
        ),
        Effect.catchCause(() =>
          Effect.sync(() => {
            if (this.generation === generation)
              this.error =
                "Passwords couldn’t complete that action. Check the values and try again.";
          }),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            this.busy = false;
          }),
        ),
      );
    });

  copy = (value: string, label = "Copied") =>
    this.handle(
      (this.platform.device?.copy ?? copy)(value).pipe(
        Effect.tap(() => Effect.sync(() => this.notify(label))),
      ),
    );

  download = (name: string, file: Blob) => (this.platform.device?.download ?? download)(name, file);

  theme = Effect.gen({ self: this }, function* () {
    this.dark = !this.dark;
    if (this.platform.device) yield* this.platform.device.theme(this.dark).pipe(Effect.ignore);
    yield* Effect.try(() => {
      localStorage.setItem("artisan.passwords.theme", this.dark ? "dark" : "light");
      if (this.platform.account)
        document.cookie =
          "landing_theme=" +
          (this.dark ? "dark" : "light") +
          "; Path=/; Max-Age=31536000; SameSite=Lax";
    }).pipe(Effect.ignore);
  });

  start = Effect.gen({ self: this }, function* () {
    const selected = yield* Effect.try(
      () =>
        document.cookie.match(/(?:^|; )landing_theme=(dark|light)/)?.[1] ??
        localStorage.getItem("artisan.passwords.theme"),
    ).pipe(Effect.orElseSucceed(() => null));
    this.dark = selected ? selected === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    yield* this.handle(
      Effect.gen({ self: this }, function* () {
        if (this.platform.account) {
          const url = new URL(location.href);
          this.authorization = Option.getOrNull(authorization_from(url));
          this.deferred =
            reference_from(url.hash) ??
            (url.searchParams.get("resume") === "1" ? yield* resume : null);
        }
        this.saved = yield* read;
        if (this.saved && !this.platform.device) {
          const local = yield* read_unlock.pipe(Effect.orElseSucceed(() => null));
          if (local?.owner === this.saved.lock.owner) this.device_key = local;
        }
        const ceremony = new URLSearchParams(location.search).get("passkey");
        if (this.platform.passkeys && ceremony !== null) {
          const id = Number(ceremony);
          this.ceremony = { id, request: yield* this.platform.passkeys.request(id) };
        }
        if (this.platform.popup) {
          this.website = yield* this.platform.popup.page;
          if (this.website)
            this.site_fields = yield* this.platform.popup
              .inspect(this.website)
              .pipe(Effect.orElseSucceed(() => null));
          this.category = "This website";
        }
        if (this.platform.device) {
          yield* this.platform.device.theme(this.dark).pipe(Effect.ignore);
          const context = yield* this.platform.device.context;
          this.application = context.application ?? null;
        }
        if (this.platform.biometric) {
          this.biometrics = yield* this.platform.biometric.supported;
          this.enrolled = yield* this.platform.biometric.enrolled;
        }
        if (this.platform.memory && this.saved) {
          const user = yield* this.platform.memory
            .open(this.saved.lock)
            .pipe(Effect.orElseSucceed(() => null));
          if (user) yield* this.enter(yield* restore(user, this.saved));
        }
        this.ready = true;
        if (this.application && this.saved && this.enrolled && this.biometrics)
          yield* this.unlock("", true);
        if (this.platform.account)
          this.account = yield* this.platform.api.account.pipe(Effect.orElseSucceed(() => null));
      }),
    );
  });

  lock = () => {
    this.platform.memory?.clear();
    this.close();
  };

  close = () => {
    this.generation++;
    if (this.current) Crypto.forget_identity(this.current.user);
    this.current = null;
    this.tickets = [];
    this.browser_request = null;
    this.pending = null;
    this.incoming = null;
    this.phone = null;
    this.selected.id = "";
    this.conflict = false;
    this.offline = false;
    this.list(this.platform.popup ? "This website" : "All items");
  };

  observe = () =>
    this.platform.memory?.observe(
      () => {
        if (this.current) this.close();
      },
      (time) => {
        this.last_input = Math.max(this.last_input, time);
      },
    );

  observe_suggestions = Effect.gen({ self: this }, function* () {
    const service = this.platform.suggestions;
    if (!service) return;
    const changes = yield* Queue.sliding<void>(1);
    let dirty = false;
    yield* Effect.acquireRelease(
      Effect.sync(() =>
        service.observe((changed) => {
          dirty ||= changed;
          Queue.offerUnsafe(changes, undefined);
        }),
      ),
      (dispose) => Effect.sync(dispose),
    );
    while (true) {
      yield* Queue.take(changes);
      while (this.busy || this.page._tag === "Form") yield* Effect.sleep(50);
      if (dirty) {
        dirty = false;
        yield* this.reload.pipe(
          Effect.catch(() =>
            Effect.sync(() => {
              this.error = "Lock and unlock Passwords to load the latest changes.";
            }),
          ),
        );
      }
      this.suggestions_changed++;
    }
  }).pipe(Effect.scoped);

  reload = Effect.gen({ self: this }, function* () {
    const session = this.current;
    const before = this.saved;
    if (!session || !before) return;
    const latest = yield* read;
    if (this.current !== session || before !== this.saved) return;
    if (
      !latest ||
      latest.lock.owner !== before.lock.owner ||
      latest.lock.salt !== before.lock.salt
    ) {
      this.lock();
      return;
    }
    if (latest.version === before.version) return;
    const next = yield* restore(session.user, latest);
    if (this.current !== session || before !== this.saved) return;
    this.saved = latest;
    this.current = { ...next, status: session.status };
  });

  retain = Effect.gen({ self: this }, function* () {
    const current = this.current;
    if (!current || !this.platform.memory || this.last_input === this.retained) return;
    this.retained = this.last_input;
    yield* this.platform.memory.retain(current, this.last_input).pipe(Effect.ignore);
  });

  sign_in = Effect.gen({ self: this }, function* () {
    const reference = reference_from(location.hash) ?? this.deferred;
    if (reference)
      yield* Effect.try({
        try: () =>
          sessionStorage.setItem(resume_key, String(Date.now() + 300000) + ":" + reference),
        catch: () =>
          new Invalid({
            message: "Allow session storage or sign in first and reopen the request link.",
          }),
      });
    const path = reference ? "/passwords?resume=1" : "/passwords";
    window.location.assign("/auth?return_to=" + encodeURIComponent(path));
  });

  open_request = () => {
    const reference = reference_from(window.location.hash);
    this.deferred = reference;
    if (this.current && reference) this.go(Page.Request({ reference }));
  };

  confirm = (password: string, biometric = false) =>
    Effect.gen({ self: this }, function* () {
      const current = this.current;
      if (!current) return yield* denied("Unlock Passwords first.");
      const proof =
        biometric && this.platform.biometric && this.enrolled
          ? yield* Crypto.recover(yield* this.platform.biometric.unlock)
          : yield* Crypto.unlock(current.lock, password);
      Crypto.forget_identity(proof);
      if (current !== this.current || proof.profile.id !== current.user.profile.id)
        return yield* denied("Unlock Passwords again.");
    });

  touch = () => {
    const now = Date.now();
    if (this.current && now - this.last_input >= this.current.preferences.auto_lock * 60000)
      this.lock();
    this.last_input = now;
  };

  tick = () => {
    this.now = Date.now();
    if (this.message && this.now >= this.notice_until) this.message = "";
    if (this.current && this.now - this.last_input >= this.current.preferences.auto_lock * 60000)
      this.lock();
  };

  persist = (session: Session, activate = true) =>
    Effect.gen({ self: this }, function* () {
      if (!this.current && this.generation !== this.started)
        return yield* denied("Passwords locked.");
      const version = this.saved?.version ?? null;
      const generation = this.generation;
      const next = yield* snapshot(session);
      if (generation !== this.generation) return yield* denied("Passwords locked.");
      yield* store(next, version);
      this.saved = next;
      if (generation !== this.generation) return yield* denied("Passwords locked.");
      if (activate) {
        this.current = session;
        yield* this.retain;
      }
    });

  clear_unlock = Effect.gen({ self: this }, function* () {
    this.device_key = null;
    yield* save_unlock(null).pipe(Effect.ignore);
  });

  disconnect = (session: Session, activate = true) =>
    Effect.uninterruptible(
      Effect.gen({ self: this }, function* () {
        const link = session.preferences.connection;
        if (!link || (activate && this.current !== session)) return session;
        const local = disconnect(session);
        yield* this.persist(local, activate);
        yield* this.clear_unlock;
        if (this.platform.agents)
          yield* this.platform.agents.disconnect(link.device).pipe(Effect.ignore);
        this.tickets = [];
        this.browser_request = null;
        this.phone = null;
        this.incoming = null;
        this.code_request = null;
        this.offline = false;
        this.conflict = false;
        return local;
      }),
    );

  remember_device = (session: Session) =>
    Effect.gen({ self: this }, function* () {
      if (this.platform.device || !session.status) return;
      const { device, devices } = session.status;
      const available = devices.some(
        (item) => item.id !== device && (item.label === "Android" || item.label === "iPhone"),
      );
      if (!available) {
        if (this.device_key) yield* this.clear_unlock;
        return;
      }
      if (this.device_key?.device === device) return;
      const local = Phone.remember(session.user, device);
      this.device_key = local;
      yield* save_unlock(local).pipe(Effect.ignore);
    });

  check_phone = Effect.gen({ self: this }, function* () {
    const session = this.current;
    const connection = session?.preferences.connection;
    if (!connection || this.application || this.platform.popup) return;
    const result = yield* this.platform.api
      .phone(connection)
      .pipe(Effect.orElseSucceed(() => null));
    if (this.current === session && result) this.phone = result;
  });

  inbox = Effect.gen({ self: this }, function* () {
    const session = this.current;
    const connection = session?.preferences.connection;
    if (
      this.platform.popup &&
      this.platform.agents &&
      connection &&
      session &&
      !this.busy &&
      !document.hidden &&
      this.page._tag === "List"
    ) {
      const tickets = yield* this.platform.agents.list.pipe(Effect.orElseSucceed(() => []));
      const pending = yield* waiting_for_approval(this.platform.api, session, tickets).pipe(
        Effect.orElseSucceed(() => null),
      );
      if (this.current === session) {
        this.tickets = tickets;
        this.browser_request = pending;
      }
    }
    if (this.platform.device && connection && !document.hidden && !this.busy)
      yield* this.check_phone;
    if (
      !this.platform.device ||
      (!this.enrolled && !this.platform.device.codes) ||
      this.application ||
      this.busy ||
      !connection ||
      !session?.status ||
      document.hidden
    )
      return;
    const request = yield* Phone.inbox(this.platform.api, connection, session.user).pipe(
      Effect.orElseSucceed(() => null),
    );
    if (this.current === session && !this.busy)
      this.incoming = request?.code || this.enrolled ? request : null;
  });

  by_phone = Effect.gen({ self: this }, function* () {
    const local = this.device_key;
    if (!local || local.owner !== this.saved?.lock.owner)
      return yield* denied("Link a phone to this vault first.");
    this.pending = yield* Phone.request_unlock(this.platform.api, local, Date.now());
  });

  refresh = (keep_both = false) =>
    Effect.gen({ self: this }, function* () {
      const local = this.current;
      if (!local?.preferences.connection) return;
      this.last_sync = Date.now();
      const latest = yield* sync(local, this.platform.api, keep_both).pipe(
        Effect.tapError((failure) =>
          failure._tag === "Disconnected"
            ? Effect.asVoid(this.disconnect(local))
            : Effect.sync(() => {
                if (this.current !== local) return;
                this.offline = true;
                this.conflict = failure._tag === "Conflict";
              }),
        ),
      );
      if (this.current !== local) return;
      const same =
        latest.vaults.length === local.vaults.length &&
        latest.vaults.every((vault) => {
          const previous = find_vault(local, vault.packet.access.vault);
          return (
            previous?.packet.signature === vault.packet.signature &&
            previous.base?.stamp === vault.base?.stamp
          );
        });
      if (same) this.current = latest;
      else yield* this.persist(latest);
      yield* this.remember_device(latest);
      this.conflict = false;
      this.offline = false;
    });

  save = (session: Session) =>
    Effect.gen({ self: this }, function* () {
      const generation = this.generation;
      yield* this.persist(session);
      yield* this.refresh().pipe(
        Effect.catch((failure) =>
          Effect.sync(() => {
            if (this.generation === generation)
              this.error = "Saved on this device. " + failure.message;
          }),
        ),
      );
    }).pipe(Effect.uninterruptible);

  enter = (session: Session) =>
    Effect.gen({ self: this }, function* () {
      if (this.generation !== this.started) return yield* denied("Passwords locked.");
      this.last_input = Date.now();
      let latest = session;
      if (session.preferences.connection) {
        this.last_sync = Date.now();
        latest = yield* sync(session, this.platform.api).pipe(
          Effect.catch((failure) =>
            failure._tag === "Disconnected"
              ? this.disconnect(session, false).pipe(
                  Effect.tap(() =>
                    Effect.sync(() => {
                      this.error = failure.message;
                    }),
                  ),
                )
              : Effect.sync(() => {
                  this.offline = true;
                  this.error = failure.message;
                  this.conflict = failure._tag === "Conflict";
                  return session;
                }),
          ),
        );
        if (
          latest.vaults.length !== session.vaults.length ||
          latest.vaults.some((vault) => {
            const previous = find_vault(session, vault.packet.access.vault);
            return (
              vault.packet.signature !== previous?.packet.signature ||
              vault.base?.stamp !== previous?.base?.stamp
            );
          })
        )
          yield* this.persist(latest, false);
      }
      if (this.generation !== this.started) return;
      const popup = this.platform.popup;
      const site = this.website;
      const handoff =
        popup && site && latest.preferences.connection
          ? yield* popup.reference(site).pipe(
              Effect.flatMap((reference) =>
                reference
                  ? first_login(this.platform.api, latest, site, reference)
                  : Effect.succeed(null),
              ),
              Effect.orElseSucceed(() => null),
            )
          : null;
      if (this.generation !== this.started) return;
      const request = popup ? handoff : (reference_from(window.location.hash) ?? this.deferred);
      if (request) this.go(Page.Request({ reference: request }));
      else if (
        !latest.preferences.connection &&
        (!latest.vaults.length || location.hash === "#sync")
      )
        this.go(Page.Section({ name: "Settings" }));
      if (this.platform.agents) this.tickets = yield* this.platform.agents.list;
      if (this.generation !== this.started) return;
      yield* this.remember_device(latest);
      if (this.generation !== this.started) return;
      this.retained = 0;
      if (this.platform.memory) {
        const input = this.last_input;
        yield* this.platform.memory.retain(latest, input);
        if (this.generation !== this.started) {
          this.platform.memory.clear();
          return;
        }
        this.retained = input;
      }
      this.current = latest;
    });

  unlock = (password: string, biometric = false) =>
    Effect.gen({ self: this }, function* () {
      const saved = yield* read;
      if (!saved) return yield* invalid("This device no longer has a vault.");
      const user =
        biometric && this.platform.biometric
          ? yield* Crypto.recover(yield* this.platform.biometric.unlock)
          : yield* Crypto.unlock(saved.lock, password);
      const opened = yield* restore(user, saved);
      this.saved = saved;
      yield* this.enter(opened);
    });

  connection = (user: Crypto.Identity) =>
    Effect.gen({ self: this }, function* () {
      const account = this.account;
      if (!account) return yield* denied("Sign in to Artisan Street to sync this device.");
      const connection = yield* this.platform.api.enroll(user, account, this.platform.label);
      this.account = { ...account, profile_id: user.profile.id };
      return connection;
    });

  attach = (session: Session, register: Operation<Connection>) =>
    Effect.uninterruptible(
      Effect.gen({ self: this }, function* () {
        if (this.current !== session) return yield* denied("Unlock Passwords again.");
        const connection = yield* register;
        const revoke = this.platform.api.revoke(connection, connection.device).pipe(Effect.ignore);
        if (this.current !== session) return yield* revoke;
        const next = { ...session, preferences: { ...session.preferences, connection } };
        yield* this.persist(next).pipe(Effect.tapError(() => revoke));
        yield* this.refresh();
        if (this.synced) {
          this.notify("Sync is on");
          if (this.deferred) this.go(Page.Request({ reference: this.deferred }));
        }
      }),
    );

  setup = (user: Crypto.Identity, lock: Crypto.Lock, create: boolean, connect: boolean) =>
    Effect.gen({ self: this }, function* () {
      const connection = connect ? yield* this.connection(user) : null;
      const empty = initial_session(user, lock, connection);
      const session = create ? yield* add_vault(empty, "Personal", Date.now()) : empty;
      yield* this.persist(session, false);
      yield* this.enter(session);
    });

  start_pair = Effect.gen({ self: this }, function* () {
    this.pending = yield* pair(this.platform.api, this.platform.label);
  });

  poll = (password: string) =>
    Effect.gen({ self: this }, function* () {
      const pending = this.pending;
      if (!pending) return;
      const reply = yield* receive(this.platform.api, pending);
      if (!reply || pending !== this.pending) return;
      if (pending.intent._tag === "Unlock") {
        const local = this.device_key;
        const saved = yield* read;
        if (!local || !saved) return yield* denied("This device no longer has a vault.");
        const user = yield* Phone.finish_unlock(local, pending, reply);
        const opened = yield* restore(user, saved);
        const active = opened.preferences.connection;
        if (active?.device !== local.device) return yield* denied("This device isn’t linked.");
        const status = yield* this.platform.api.status(active);
        if (status.device !== local.device || status.profile_id !== user.profile.id)
          return yield* denied("This device isn’t linked.");
        if (pending !== this.pending) return;
        this.saved = saved;
        this.pending = null;
        return yield* this.enter(opened);
      }
      const { user, connection } = yield* finish_pair(this.platform.api, pending, reply);
      const lock = yield* Crypto.lock(user, password);
      const session = initial_session(user, lock, connection);
      yield* this.persist(session, false);
      this.pending = null;
      yield* this.enter(session);
    });

  update = (change: Change, access?: Pick<Access, "policy" | "members">, destination?: Page) =>
    Effect.gen({ self: this }, function* () {
      const session = this.current;
      const vault = this.vault;
      if (!session || !vault) return yield* denied("Select a vault.");
      const next = yield* edit(session, vault.packet.access.vault, change, Date.now(), access);
      const current = this.page;
      yield* this.save(next);
      if (destination && this.page === current) this.page = destination;
    });
}
