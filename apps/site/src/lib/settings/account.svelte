<script lang="ts" effect>
  import { Effect, Option } from "effect";
  import { VITE_EDITOR_ORIGIN } from "$app/env/public";
  import { page } from "$app/state";
  import type { CoreApi, CoreFailure } from "@artisanstreet/core-client";
  import Card from "../card/card.svelte";
  import Section from "./section.svelte";
  import Row from "./row.svelte";
  import Button from "./button.svelte";
  import Field from "./field.svelte";
  import Qr from "./qr.svelte";
  import { friendly_error } from "./messages.ts";
  import {
    add_passkey,
    remove_passkey,
    type PasskeyUnavailable,
    cancel_deletion,
    disconnect_app,
    confirm_enrollment,
    enable_email,
    load_snapshot,
    open_sign_in,
    remove_computer,
    remove_method,
    rename_computer,
    request_deletion,
    revoke_session,
    sign_out,
    sign_out_everywhere,
    start_enrollment,
    turn_off_totp,
  } from "./actions.ts";
  import {
    allowance_label,
    connection_detail,
    Asking,
    Deletion,
    deletion_of,
    format_day,
    kind_names,
    link_notice_of,
    live_machines,
    live_sessions,
    machine_detail,
    credentials_of,
    MethodRow,
    Notice,
    notice_in,
    plan_detail,
    plan_name,
    session_detail,
    session_title,
    Settings,
    usage_detail,
    type Kind,
    type Section as SectionKey,
  } from "./model.ts";
  import fallback_glyph from "../assets/user.svg?url";
  import google_glyph from "../assets/google.svg?url";
  import github_glyph from "../assets/github.svg?url";

  const here = page.url.pathname;
  const link_url = (kind: Kind, account_id: string) =>
    `/auth/link?${new URLSearchParams({ provider: kind, account: account_id, return_to: here })}`;

  let settings: Settings = $state(Settings.Loading());
  let notice: Option.Option<Notice> = $state(link_notice_of(page.url));
  let busy = $state(false);
  let asking: Asking = $state(Asking.Nothing());
  let code = $state("");
  let passkey_name = $state("");
  let computer_name = $state("");

  const signed_out = (failure: CoreFailure) => failure._tag === "ApiFailure" && failure.status === 401;

  const read = load_snapshot.pipe(
    Effect.map((snapshot) => Settings.Ready({ snapshot })),
    Effect.catch((failure) =>
      signed_out(failure)
        ? Effect.as(open_sign_in(here), Settings.Loading())
        : Effect.succeed(Settings.Failed({ message: friendly_error(failure) })),
    ),
  );

  settings = yield* read;

  const reset = () => {
    asking = Asking.Nothing();
    code = "";
    passkey_name = "";
  };

  const ask = (next: Asking) => () => {
    notice = Option.none();
    code = "";
    passkey_name = "";
    asking = next;
  };

  const ask_name = (id: string, label: string) => () => {
    ask(Asking.RenameComputer({ id }))();
    computer_name = label;
  };

  const report = (section: SectionKey) => (failure: CoreFailure | PasskeyUnavailable) =>
    Effect.sync(() => {
      notice = Option.some(Notice.Failed({ section, message: friendly_error(failure) }));
    });

  const working = <E,>(work: Effect.Effect<void, E, CoreApi>) =>
    Effect.gen(function* () {
      busy = true;
      notice = Option.none();
      yield* work;
    }).pipe(Effect.ensuring(Effect.sync(() => (busy = false))));

  const act = (section: SectionKey, work: Effect.Effect<void, CoreFailure | PasskeyUnavailable, CoreApi>, done: string | null) =>
    working(
      Effect.gen(function* () {
        yield* work;
        settings = yield* read;
        reset();
        notice = Option.fromNullishOr(done).pipe(Option.map((message) => Notice.Done({ section, message })));
      }).pipe(Effect.catch(report(section))),
    );

  const leave = (section: SectionKey, work: Effect.Effect<void, CoreFailure, CoreApi>) =>
    working(
      Effect.gen(function* () {
        yield* work;
        settings = Settings.Loading();
        settings = yield* read;
      }).pipe(Effect.catch(report(section))),
    );

  const mcp_address = `${VITE_EDITOR_ORIGIN}/mcp`;
  let address_copied = $state(false);

  const copy_address = Effect.gen(function* () {
    yield* Effect.tryPromise(() => navigator.clipboard.writeText(mcp_address));
    address_copied = true;
    yield* Effect.sleep("2 seconds");
    address_copied = false;
  }).pipe(
    Effect.catch(() =>
      Effect.sync(() => {
        notice = Option.some(Notice.Failed({ section: "apps", message: "Couldn't copy. Select the address instead." }));
      }),
    ),
  );

  const begin_enrollment = working(
    Effect.gen(function* () {
      const enrollment = yield* start_enrollment;
      code = "";
      asking = Asking.Enroll({ enrollment });
    }).pipe(Effect.catch(report("security"))),
  );
</script>

{#snippet feedback(section: SectionKey)}
  {@const found = notice_in(section)(notice)}
  {#if Option.isSome(found)}
    <p class="notice" data-tone={found.value._tag} role={Notice.$is("Failed")(found.value) ? "alert" : "status"}>
      {found.value.message}
    </p>
  {/if}
{/snippet}

<main id="main-content" tabindex="-1">
  <div class="frame">
    <Card radius="var(--outer-radius)">
      <div class="stack">
        <header>
          <a class="wordmark" href="/" aria-label="Artisan Street home"></a>
          <h1>Account</h1>
        </header>
        {#if Settings.$is("Loading")(settings)}
          <p class="quiet" role="status">Loading your account…</p>
        {:else if Settings.$is("Failed")(settings)}
          <p class="notice" data-tone="Failed" role="alert">{settings.message}</p>
        {:else}
          {@const snapshot = settings.snapshot}
          {@const me = snapshot.me}
          {@const totp_on = me.totp_enrolled}
          {@const credentials = credentials_of(snapshot.methods, snapshot.passkeys)}
          {@const now = Date.now()}
          {@const sessions = live_sessions(snapshot.sessions, now)}
          {@const machines = live_machines(snapshot.machines)}
          {@const deletion = deletion_of(snapshot.deletion)}

          {#if Deletion.$is("Scheduled")(deletion)}
            <section aria-labelledby="deletion-heading">
              <h2 id="deletion-heading">Deletion scheduled</h2>
              <Section>
                <Row
                  title="This account will be deleted"
                  detail={`On ${format_day(deletion.purge_after)}. Until then you can keep it.`}
                >
                  {#snippet action()}
                    <Button
                      disabled={busy}
                      onclick={yield* act("danger", cancel_deletion, "Deletion cancelled. Your account stays.")}
                    >
                      Keep my account
                    </Button>
                  {/snippet}
                </Row>
              </Section>
            </section>
          {/if}

          <section aria-labelledby="who-heading">
            <h2 id="who-heading">Signed in as</h2>
            <Section>
              <Row title={me.display_name.trim() || me.email} detail={me.email}>
                {#snippet leading()}
                  <span class="portrait" aria-hidden="true">
                    {#if me.avatar_url}
                      <img src={me.avatar_url} alt="" width="96" height="96" referrerpolicy="no-referrer" />
                    {:else}
                      <span class="glyph" style:--icon={`url("${fallback_glyph}")`}></span>
                    {/if}
                  </span>
                {/snippet}
                {#snippet action()}
                  <Button tone="secondary" disabled={busy} onclick={yield* leave("account", sign_out)}>Sign out</Button>
                {/snippet}
              </Row>
              {@render feedback("account")}
            </Section>
          </section>

          <section aria-labelledby="plan-heading">
            <h2 id="plan-heading">Plan</h2>
            <Section>
              <Row title={plan_name(me.subscription)} detail={plan_detail(me.subscription)} />
              <Row title="ADR transfer" detail={usage_detail(snapshot.quota)}>
                {#snippet action()}
                  {@const allowance = allowance_label(snapshot.quota.allowance)}
                  <span class="allowance" data-kind={snapshot.quota.allowance.kind} role="img" aria-label={allowance.spoken}>
                    {allowance.shown}
                  </span>
                {/snippet}
              </Row>
            </Section>
          </section>

          <section aria-labelledby="sessions-heading">
            <h2 id="sessions-heading">Sessions</h2>
            <p class="about">Browsers and apps signed in to your account.</p>
            <Section>
              {#each sessions as session (session.id)}
                <Row title={session_title(session)} detail={session_detail(session, now)}>
                  {#snippet title_extra()}
                    {#if session.is_current}<span class="badge">This browser</span>{/if}
                  {/snippet}
                  {#snippet action()}
                    {#if !session.is_current}
                      <Button
                        tone="secondary"
                        disabled={busy}
                        aria-label={`Sign out ${session_title(session)}`}
                        onclick={yield* act("sessions", revoke_session(session.id), "That session is signed out.")}
                      >
                        Sign out
                      </Button>
                    {/if}
                  {/snippet}
                </Row>
              {/each}
              <Row title="Sign out everywhere" detail="Ends every session, including this one.">
                {#snippet action()}
                  <Button tone="solid-danger" disabled={busy} onclick={yield* leave("sessions", sign_out_everywhere)}>
                    Sign out everywhere
                  </Button>
                {/snippet}
              </Row>
              {@render feedback("sessions")}
            </Section>
          </section>

          <section aria-labelledby="computers-heading">
            <h2 id="computers-heading">Computers</h2>
            <p class="about">Computers where Artisan is signed in to your account.</p>
            <Section>
              {#each machines as machine (machine.id)}
                {@const confirming = Asking.$is("RemoveComputer")(asking) && asking.id === machine.id}
                {@const renaming = Asking.$is("RenameComputer")(asking) && asking.id === machine.id}
                <Row title={machine.label.trim() || "Computer"} detail={machine_detail(machine, now)}>
                  {#snippet action()}
                    {#if !confirming && !renaming}
                      <Button
                        tone="secondary"
                        disabled={busy}
                        aria-label={`Rename ${machine.label}`}
                        onclick={ask_name(machine.id, machine.label)}
                      >
                        Rename
                      </Button>
                      <Button
                        tone="secondary"
                        disabled={busy}
                        aria-label={`Remove ${machine.label}`}
                        onclick={ask(Asking.RemoveComputer({ id: machine.id }))}
                      >
                        Remove
                      </Button>
                    {/if}
                  {/snippet}
                  {#if confirming}
                    <div class="confirm">
                      <p>
                        Artisan on this computer is signed out and you can no longer reach it from your other devices.
                        Sign in on it again to add it back.
                      </p>
                      <div class="buttons">
                        <Button
                          tone="danger"
                          disabled={busy}
                          onclick={yield* act("computers", remove_computer(machine.id), "That computer is removed.")}
                        >
                          Remove computer
                        </Button>
                        <Button tone="secondary" disabled={busy} onclick={reset}>Cancel</Button>
                      </div>
                    </div>
                  {:else if renaming}
                    <div class="confirm">
                      <Field id="computer-name" label="Name" purpose="name" placeholder="Computer" bind:value={computer_name} />
                      <div class="buttons">
                        <Button
                          disabled={busy || computer_name.trim() === ""}
                          onclick={yield* act("computers", rename_computer(machine.id, computer_name), "That computer is renamed.")}
                        >
                          Save name
                        </Button>
                        <Button tone="secondary" disabled={busy} onclick={reset}>Cancel</Button>
                      </div>
                    </div>
                  {/if}
                </Row>
              {:else}
                <p class="empty">No computers yet. Sign in to Artisan on a computer to add it.</p>
              {/each}
              {@render feedback("computers")}
            </Section>
          </section>

          <section aria-labelledby="apps-heading">
            <h2 id="apps-heading">Connected apps</h2>
            <p class="about">
              Let ChatGPT and other apps start and follow work in Artisan Editor. Add this address as a custom MCP server
              in the app, then sign in.
            </p>
            <Section>
              <Row title={mcp_address} detail="MCP address">
                {#snippet action()}
                  <Button tone="secondary" onclick={yield* copy_address} aria-label="Copy the MCP address">
                    {address_copied ? "Copied" : "Copy"}
                  </Button>
                {/snippet}
              </Row>
              {#each snapshot.connections as connection (connection.id)}
                {@const confirming = Asking.$is("DisconnectApp")(asking) && asking.id === connection.id}
                <Row title={connection.name} detail={connection_detail(connection, now)}>
                  {#snippet action()}
                    {#if !confirming}
                      <Button
                        tone="secondary"
                        disabled={busy}
                        aria-label={`Disconnect ${connection.name}`}
                        onclick={ask(Asking.DisconnectApp({ id: connection.id }))}
                      >
                        Disconnect
                      </Button>
                    {/if}
                  {/snippet}
                  {#if confirming}
                    <div class="confirm">
                      <p>{connection.name} can no longer reach your computers. Work it already started keeps running.</p>
                      <div class="buttons">
                        <Button
                          tone="danger"
                          disabled={busy}
                          onclick={yield* act("apps", disconnect_app(connection.id), "That app is disconnected.")}
                        >
                          Disconnect app
                        </Button>
                        <Button tone="secondary" disabled={busy} onclick={reset}>Cancel</Button>
                      </div>
                    </div>
                  {/if}
                </Row>
              {/each}
              {@render feedback("apps")}
            </Section>
          </section>

          <section aria-labelledby="methods-heading">
            <h2 id="methods-heading">Sign-in methods</h2>
            <p class="about">Keep at least one sign-in method or passkey on your account.</p>
            <Section>
              {#each credentials.rows as method (method.kind)}
                {@const kind = method.kind}
                {@const confirming = Asking.$is("RemoveMethod")(asking) && asking.kind === kind}
                <Row
                  title={kind_names[kind]}
                  detail={MethodRow.$match(method, {
                    Linked: ({ since }) =>
                      kind === "email"
                        ? `${snapshot.methods.email}, since ${format_day(since)}`
                        : `Linked ${format_day(since)}`,
                    Unlinked: () => (kind === "email" ? "Off" : "Not linked"),
                    Retired: () => "Not available for this account",
                  })}
                >
                  {#snippet leading()}
                    {#if kind === "email"}
                      <svg class="method-icon" viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M4 5h16a2 2 0 0 1 2 2v.2l-10 6-10-6V7a2 2 0 0 1 2-2Zm-2 4.5 9.49 5.7a1 1 0 0 0 1.02 0L22 9.5V17a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9.5Z"/></svg>
                    {:else}
                      <span class="method-icon provider-icon" style:--icon={`url("${kind === "google" ? google_glyph : github_glyph}")`} aria-hidden="true"></span>
                    {/if}
                  {/snippet}
                  {#snippet action()}
                    {#if MethodRow.$is("Linked")(method)}
                      {#if !confirming}
                        <Button
                          tone="secondary"
                          disabled={busy || !method.removable}
                          title={!method.removable ? "Keep at least one sign-in method" : undefined}
                          onclick={ask(Asking.RemoveMethod({ kind }))}
                        >
                          {kind === "email" ? "Turn off" : "Unlink"}
                        </Button>
                      {/if}
                    {:else if MethodRow.$is("Unlinked")(method) && kind === "email"}
                      <Button tone="secondary" disabled={busy} onclick={yield* act("methods", enable_email, "Email links work again.")}>
                        Turn on
                      </Button>
                    {:else if kind !== "email"}
                      <a class="secondary-button link" href={link_url(kind, me.account_id)}>Link</a>
                    {/if}
                  {/snippet}
                  {#if confirming}
                    <div class="confirm">
                      <p>
                        You won't be able to sign in with {kind_names[kind]} anymore.
                        {totp_on ? "Confirm with a code from your authenticator." : ""}
                      </p>
                      {#if totp_on}
                        <Field id="remove-code" label="Authenticator code" bind:value={code} readonly={busy} />
                      {/if}
                      <div class="buttons">
                        <Button
                          tone="danger"
                          disabled={busy}
                          onclick={yield* act("methods", remove_method(kind, code), `${kind_names[kind]} is removed.`)}
                        >
                          Remove {kind_names[kind]}
                        </Button>
                        <Button tone="secondary" disabled={busy} onclick={reset}>Cancel</Button>
                      </div>
                    </div>
                  {/if}
                </Row>
              {/each}
              {@render feedback("methods")}
            </Section>
          </section>

          <section aria-labelledby="passkeys-heading">
            <h2 id="passkeys-heading">Passkeys</h2>
            <p class="about">Sign in with a device or password manager.</p>
            <Section>
              {#each snapshot.passkeys as passkey (passkey.id)}
                {@const confirming = Asking.$is("RemovePasskey")(asking) && asking.id === passkey.id}
                <Row
                  title={passkey.name}
                  detail={passkey.last_used_at ? "Last used " + format_day(passkey.last_used_at) : "Added " + format_day(passkey.created_at)}
                >
                  {#snippet action()}
                    {#if credentials.removable && !confirming}
                      <Button tone="secondary" disabled={busy} onclick={ask(Asking.RemovePasskey({ id: passkey.id }))}>
                        Remove…
                      </Button>
                    {/if}
                  {/snippet}
                  {#if confirming}
                    <div class="confirm">
                      <p>This passkey will stop working in Artisan. You can delete its saved copy on the device separately.</p>
                      {#if totp_on}
                        <Field id="revoke-key-code" label="Authenticator code" bind:value={code} readonly={busy} />
                      {/if}
                      <div class="buttons">
                        <Button
                          tone="danger"
                          disabled={busy || (totp_on && !code.trim())}
                          onclick={yield* act("passkeys", remove_passkey(passkey.id, code), "Passkey removed.")}
                        >Remove passkey</Button>
                        <Button tone="secondary" disabled={busy} onclick={reset}>Cancel</Button>
                      </div>
                    </div>
                  {/if}
                </Row>
              {/each}
              <Row
                title={snapshot.passkeys.length === 0 ? "Add your first passkey" : "Add another passkey"}
                detail={credentials.legacy ? "Adding a passkey permanently turns off email sign-in." : "Use your screen lock or security key."}
              >
                {#snippet action()}
                  {#if !Asking.$is("AddPasskey")(asking)}
                    <Button tone="default" disabled={busy} onclick={ask(Asking.AddPasskey())}>Add passkey</Button>
                  {/if}
                {/snippet}
                {#if Asking.$is("AddPasskey")(asking)}
                  <div class="confirm">
                    <Field
                      id="passkey-name"
                      label="Passkey name"
                      purpose="name"
                      placeholder="My laptop"
                      bind:value={passkey_name}
                      readonly={busy}
                    />
                    {#if totp_on}
                      <Field id="add-key-code" label="Authenticator code" bind:value={code} readonly={busy} />
                    {/if}
                    <div class="buttons">
                      <Button
                        disabled={busy || !passkey_name.trim() || (totp_on && !code.trim())}
                        onclick={yield* act("passkeys", add_passkey(passkey_name, code), "Passkey added.")}
                      >Create passkey</Button>
                      <Button tone="secondary" disabled={busy} onclick={reset}>Cancel</Button>
                    </div>
                  </div>
                {/if}
              </Row>
              {@render feedback("passkeys")}
            </Section>
          </section>

          <section aria-labelledby="two-step-heading">
            <h2 id="two-step-heading">Two-step sign-in</h2>
            <p class="about">Protect email and provider sign-ins with your authenticator app.</p>
            <Section>
              <Row
                title={totp_on ? "On" : "Off"}
                detail={totp_on ? "Your authenticator is set up." : "You haven’t set up an authenticator app."}
              >
                {#snippet action()}
                  {#if totp_on && !Asking.$is("TurnOffTwoStep")(asking)}
                    <Button tone="secondary" disabled={busy} onclick={ask(Asking.TurnOffTwoStep())}>Turn off</Button>
                  {:else if !totp_on && !Asking.$is("Enroll")(asking)}
                    <Button disabled={busy} onclick={yield* begin_enrollment}>Set up</Button>
                  {/if}
                {/snippet}
                {#if Asking.$is("Enroll")(asking)}
                  {@const enrollment = asking.enrollment}
                  <div class="enroll">
                    <Qr cells={enrollment.qr} />
                    <div class="steps">
                      <p>Scan this with your authenticator app, then enter the code it shows.</p>
                      <details>
                        <summary>Can't scan it?</summary>
                        <code class="secret">{enrollment.otpauth_url}</code>
                      </details>
                      <Field id="enroll-code" label="Authenticator code" bind:value={code} readonly={busy} />
                    </div>
                  </div>
                  <div class="recovery">
                    <p>
                      Recovery codes. Each one signs you in once if you lose your authenticator. Save them somewhere
                      safe; they won't be shown again.
                    </p>
                    <ul>
                      {#each enrollment.recovery_codes as recovery (recovery)}
                        <li><code>{recovery}</code></li>
                      {/each}
                    </ul>
                  </div>
                  <div class="buttons">
                    <Button
                      disabled={busy || code.trim() === ""}
                      onclick={yield* act("security", confirm_enrollment(code), "Two-step sign-in is on.")}
                    >
                      Turn on
                    </Button>
                    <Button tone="secondary" disabled={busy} onclick={reset}>Cancel</Button>
                  </div>
                {:else if Asking.$is("TurnOffTwoStep")(asking)}
                  <div class="confirm">
                    <p>Signing in will only need your email link or provider. Your recovery codes stop working.</p>
                    <Field id="disable-code" label="Authenticator code" bind:value={code} readonly={busy} />
                    <div class="buttons">
                      <Button
                        tone="danger"
                        disabled={busy || code.trim() === ""}
                        onclick={yield* act("security", turn_off_totp(code), "Two-step sign-in is off.")}
                      >
                        Turn off
                      </Button>
                      <Button tone="secondary" disabled={busy} onclick={reset}>Cancel</Button>
                    </div>
                  </div>
                {/if}
              </Row>
              {@render feedback("security")}
            </Section>
          </section>

          <section aria-labelledby="delete-heading">
            <h2 id="delete-heading">Delete account</h2>
            <Section>
              {#if Deletion.$is("Scheduled")(deletion)}
                <Row title="Deletion scheduled" detail={`Your account will be deleted on ${format_day(deletion.purge_after)}.`} />
              {:else}
                <Row title="Delete account" detail="There's a grace period, and you can cancel during it.">
                  {#snippet action()}
                    {#if !Asking.$is("Delete")(asking)}
                      <Button tone="danger" disabled={busy} onclick={ask(Asking.Delete())}>Delete…</Button>
                    {/if}
                  {/snippet}
                  {#if Asking.$is("Delete")(asking)}
                    <div class="confirm">
                      <p>
                        Your account, computers and saved sign-ins will be deleted after a grace period. You can cancel
                        until then.
                      </p>
                      {#if totp_on}
                        <Field id="delete-code" label="Authenticator code" bind:value={code} readonly={busy} />
                      {/if}
                      <div class="buttons">
                        <Button
                          tone="danger"
                          disabled={busy || (totp_on && code.trim() === "")}
                          onclick={yield* act("danger", request_deletion(code), "Deletion scheduled.")}
                        >
                          Delete my account
                        </Button>
                        <Button tone="secondary" disabled={busy} onclick={reset}>Cancel</Button>
                      </div>
                    </div>
                  {/if}
                </Row>
              {/if}
              {@render feedback("danger")}
            </Section>
          </section>
        {/if}
      </div>
    </Card>
  </div>
</main>

<style>
  main {
    min-height: 100dvh;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
    padding-block: var(--sp-8);
  }

  .frame {
    --inset: var(--sp-2);
    --outer-radius: calc(var(--radius-md) + var(--inset));
    display: flex;
    flex-direction: column;
    width: min(40rem, 100% - 2rem);
    align-self: start;
  }

  .stack {
    position: relative;
    z-index: 2;
    display: flex;
    flex-direction: column;
    gap: var(--sp-6);
    padding: 0 var(--inset) var(--inset);
  }

  header {
    display: flex;
    align-items: end;
    justify-content: space-between;
    padding: var(--sp-6) var(--sp-4) 0;
  }

  .wordmark {
    display: block;
    height: 4.5rem;
    aspect-ratio: 311 / 512;
    background-color: var(--ink);
    mask: url("../auth/assets/wordmark.svg") center / contain no-repeat;
  }

  h1 {
    margin: 0;
    font-size: 0.9375rem;
    line-height: 1.25rem;
    font-weight: 600;
  }

  section {
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
  }

  h2 {
    margin: 0;
    padding-inline: var(--sp-4);
    font-size: 0.9375rem;
    line-height: 1.25rem;
    font-weight: 600;
  }

  .about {
    margin: calc(-1 * var(--sp-1)) 0 var(--sp-1);
    padding-inline: var(--sp-4);
    font-size: 0.75rem;
    line-height: 1.125rem;
    color: var(--ink-dim);
  }

  .quiet,
  .empty {
    margin: 0;
    padding: var(--sp-4);
    font-size: 0.875rem;
    line-height: 1.25rem;
    color: var(--ink-dim);
  }

  .notice {
    margin: 0;
    padding: var(--sp-3) var(--sp-4);
    font-size: 0.8125rem;
    line-height: 1.25rem;
    color: var(--ink-dim);
  }

  .notice[data-tone="Failed"] {color: var(--err);}
  .notice[data-tone="Done"] {color: var(--ok);}

  .badge {
    padding: 0 var(--sp-2);
    color: var(--ink);
    font-size: 0.75rem;
    font-weight: 500;
    line-height: 1.25rem;
    border-radius: var(--radius-sm);
    background: var(--bg);
    box-shadow: var(--shadow-inset);
  }

  .allowance {
    font-size: 0.875rem;
    line-height: 1.25rem;
    font-variant-numeric: tabular-nums;
    color: var(--ink);
  }

  .allowance[data-kind="unlimited"] {font-size: 1.5rem;}

  .portrait {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.75rem;
    height: 2.75rem;
    overflow: hidden;
    border-radius: 6px;
    background: var(--hover-fill);
  }

  .portrait img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .glyph {
    width: 1.125rem;
    height: 1.125rem;
    background-color: var(--sky-accent);
    mask: var(--icon) center / contain no-repeat;
  }

  .method-icon {display: block; flex: none; color: var(--ink-dim);}
  .provider-icon {width: 20px; height: 20px; background: var(--ink-dim); mask: var(--icon) center / contain no-repeat;}

  .link {
    display: inline-flex;
    align-items: center;
    min-height: 2.25rem;
    padding: var(--sp-1) var(--sp-3);
    font-size: 0.875rem;
    font-weight: 500;
    line-height: 1.25rem;
    color: var(--ink);
    text-decoration: none;
    border-radius: calc(var(--radius-md) - 6px);
  }

  .confirm,
  .steps,
  .recovery {
    display: flex;
    flex-direction: column;
    gap: var(--sp-3);
  }

  .confirm p,
  .steps p,
  .recovery p {
    margin: 0;
    font-size: 0.875rem;
    line-height: 1.25rem;
    color: var(--ink-dim);
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
  }

  .enroll {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-6);
    align-items: flex-start;
  }

  details {
    font-size: 0.8125rem;
    color: var(--ink-dim);
  }

  summary {cursor: pointer;}

  .secret {
    display: block;
    margin-top: var(--sp-2);
    font-size: 0.75rem;
    word-break: break-all;
    color: var(--ink);
  }

  .recovery ul {
    display: grid;
    grid-template-columns: repeat(2, max-content);
    gap: var(--sp-1) var(--sp-6);
    margin: 0;
    padding: var(--sp-3) var(--sp-4);
    list-style: none;
    border-radius: calc(var(--radius-md) - 6px);
    background: oklch(from var(--ink) l c h / 0.04);
  }

  @media (max-width: 30rem) {
    main {padding-block: var(--sp-4);}
    .recovery ul {grid-template-columns: max-content;}
  }
</style>
