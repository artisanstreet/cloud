<script lang="ts" effect>
  import { Effect, Option } from "effect";
  import { type SecondFactor } from "@artisanstreet/core-client"
  import Phone from "../../lib/auth/sign-in/phone.svelte"
  import { page } from "$app/state";
  import { VITE_EDITOR_ORIGIN } from "$app/env/public";
  import FeedbackLabel from "../../lib/auth/feedback/feedback.svelte";
  import AuthCard from "../../lib/auth/shell/auth-card.svelte";
  import Divider from "../../lib/auth/shell/divider.svelte";
  import Field from "../../lib/auth/shell/field.svelte";
  import Heading from "../../lib/auth/shell/heading.svelte";
  import Key from "../../lib/auth/shell/key.svelte";
  import Well from "../../lib/auth/shell/well.svelte";
  import google_url from "../../lib/auth/providers/google.svg?url";
  import github_url from "../../lib/auth/providers/github.svg?url";
  import { debug_scenes } from "../../lib/auth/debug/scenes.svelte.ts";
  import { dashboard_url } from "../../lib/auth/return-to.ts";
  import { abandon, complete, edited, Flow, sign_in } from "../../lib/auth/sign-in/flow.ts";
  import { Accounts } from "../../lib/auth/sign-up/accounts.ts";
  import { Creation, Entry } from "../../lib/auth/sign-up/draft.ts";
  import SignUp from "../../lib/auth/sign-up/sign-up.svelte";
  import { Scene } from "../../lib/auth/sign-in/scenarios.ts";
  import { second_factor } from "../../lib/auth/sign-in/state.ts";
  import { OauthProblem, provider_problem_of, start_provider } from "../../lib/auth/sign-in/oauth.ts";
  import {
    checked_email,
    code_of,
    EmailField,
    email_of,
    FactorKind,
    Feedback,
    feedback_of,
    locked,
    Page,
    page_of,
    provider_feedback_of,
    SignInView,
    tone_of,
    typed_email,
    view_of,
    type Provider,
  } from "../../lib/auth/sign-in/view.ts";

  const destination = dashboard_url(
    { site: page.url.origin, editor: VITE_EDITOR_ORIGIN },
    page.url.searchParams.get("return_to"),
  );

  let value = $state("");
  let code = $state("");
  let kind: FactorKind = $state(FactorKind.Authenticator());
  let flow: Flow = $state(
    Option.match(provider_problem_of(page.url), {
      onNone: () => Flow.Idle(),
      onSome: ({ provider, problem }) => Flow.ProviderFailed({ provider, problem }),
    }),
  );
  let field: EmailField = $derived(typed_email(value));
  let entry: Entry = $state.raw(Entry.SignIn());
  let attempt = $state(0);
  let creation: Creation = $state.raw(Creation.Waiting());
  let generation = 0;
  let scene_shown = false;

  const scene_view = $derived(
    Option.fromNullishOr(debug_scenes.current?.scene).pipe(
      Option.filter(Scene.$is("SignIn")),
      Option.map((scene) => scene.view),
    ),
  );
  const view = $derived(Option.getOrElse(scene_view, () => view_of(flow, field, { kind, code })));
  const shown_page = $derived(page_of(view));
  const on_email = $derived(Page.$is("Email")(shown_page));
  const signing_up = $derived(Entry.$is("SignUp")(entry));
  const busy = $derived(locked(view) || Entry.$is("Looking")(entry));
  const feedback = $derived(feedback_of(view));
  const email_feedback = $derived(on_email ? feedback : Feedback.None());
  const code_feedback = $derived(on_email ? Feedback.None() : feedback);
  const tone = $derived(tone_of(email_feedback));
  const code_tone = $derived(tone_of(code_feedback));
  const providers: ReadonlyArray<{ id: Provider; name: string; url: string }> = [
    { id: "google", name: "Google", url: google_url },
    { id: "github", name: "GitHub", url: github_url },
  ];

  let height: number | undefined = $state();
  let settled = $state(false);
  let email_page: HTMLElement | undefined = $state();
  let code_page: HTMLElement | undefined = $state();

  const recovery = $derived(FactorKind.$is("Recovery")(kind));

  const reset_factor = () => {
    code = "";
    kind = FactorKind.Authenticator();
  };

  $effect(() => {
    Option.match(scene_view, {
      onNone: () => {
        if (scene_shown) {
          value = "";
          reset_factor();
        }
        scene_shown = false;
      },
      onSome: (scene) => {
        scene_shown = true;
        value = email_of(scene);
        code = code_of(scene);
        kind = SignInView.$is("SecondFactor")(scene) ? scene.kind : FactorKind.Authenticator();
      },
    });
  });

  const land = (next: Flow) =>
    Flow.$is("SignedIn")(next) ? Effect.sync(() => window.location.assign(next.destination)) : Effect.void;

  const emitter = (run: number) => (next: Flow) =>
    run === generation
      ? Effect.sync(() => {
          flow = next;
        }).pipe(Effect.andThen(land(next)))
      : Effect.void;

  const next_run = Effect.sync(() => (generation += 1));

  const submit_email = Effect.gen(function* () {
    const checked = checked_email(value);
    field = checked;
    if (!EmailField.$is("Filled")(checked) || busy) return;
    const run = yield* next_run;
    attempt += 1;
    entry = Entry.Looking({ email: checked.email });
    const accounts = yield* Accounts;
    const exists = yield* accounts.exists(checked.email);
    if (run !== generation) return;
    entry = exists ? Entry.SignIn() : Entry.SignUp({ email: checked.email });
    yield* exists ? sign_in(checked.email, destination, emitter(run)) : Effect.void;
  });

  const create_account = Effect.gen(function* () {
    if (!Creation.$is("Waiting")(creation)) return;
    creation = Creation.Creating();
    const accounts = yield* Accounts;
    yield* accounts.create;
    creation = Creation.Created();
  });

  const submit = Effect.suspend(() => (signing_up ? create_account : submit_email));

  const change_email = Effect.gen(function* () {
    yield* next_run;
    entry = Entry.SignIn();
    creation = Creation.Waiting();
  });

  const phone_login=$derived((Flow.$is("Approved")(flow) || Flow.$is("Finishing")(flow)) && flow.login.phone ? flow.login : null)
  const finish_phone=(factor:SecondFactor)=>Effect.suspend(()=>
    Flow.$is("Approved")(flow) && !busy
      ? complete(flow.login,factor,destination,emitter(generation))
      : Effect.void
  )

  const submit_code = Effect.suspend(() =>
    Flow.$is("Approved")(flow) && !busy
      ? complete(flow.login, second_factor(recovery, code), destination, emitter(generation))
      : Effect.void,
  );

  const redirect = (provider: Provider) =>
    Effect.gen(function* () {
      yield* abandon(flow);
      yield* next_run;
      flow = Flow.Redirecting({ provider });
      yield* start_provider(provider, destination).pipe(
        Effect.catch(() =>
          Effect.sync(() => {
            flow = Flow.ProviderFailed({ provider, problem: OauthProblem.Unavailable() });
          }),
        ),
      );
    });

  const choose = (provider: Provider) => Effect.suspend(() => (busy ? Effect.void : redirect(provider)));

  const cancel = Effect.gen(function* () {
    yield* abandon(flow);
    yield* next_run;
    flow = Flow.Idle();
    entry = Entry.SignIn();
    reset_factor();
  });

  const on_edit = () => {
    flow = edited(flow);
  };

  $effect(() => {
    const active = on_email ? email_page : code_page;
    if (active === undefined) return;
    height = active.offsetHeight;
    const frame = requestAnimationFrame(() => {
      settled = true;
    });
    const observer = new ResizeObserver(() => {
      height = active.offsetHeight;
    });
    observer.observe(active);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  });
</script>

{#snippet change()}
  <Key label="Change email" onclick={yield* change_email} />
{/snippet}

{#snippet stop()}
  <Key label="Cancel sign-in" onclick={yield* cancel} />
{/snippet}

{#snippet legal()}
  <Well>
    By continuing, you agree to our
    <a href="/terms">Terms of Service</a> and confirm you have read our
    <a href="/privacy">Privacy Policy</a>. Click
    <a href="/recover">here</a> to recover accounts.
  </Well>
{/snippet}

<AuthCard padded={false}>
  <div
    class="pages"
    data-page={on_email ? "1" : "2"}
    data-settled={settled}
    style:height={height === undefined ? undefined : `${height}px`}
  >
    <section class="page" data-side="left" data-shown={on_email} inert={!on_email} bind:this={email_page}>
      <form method="dialog" novalidate onsubmit={yield* submit}>
        <Field
          id="signin-email"
          label="Email"
          name="email"
          type="email"
          required
          autocomplete="email"
          aria-invalid={tone === "error"}
          aria-describedby="signin-feedback"
          {busy}
          readonly={signing_up}
          action={!signing_up}
          onstop={yield* cancel}
          cancel={signing_up && Creation.$is("Waiting")(creation) ? change : undefined}
          bind:value
          oninput={on_edit}
          placeholder="you@artisan.email"
        />
        <FeedbackLabel feedback={email_feedback} id="signin-feedback" />
        <div class="under">
          <div class="page choices" data-side="left" data-shown={!signing_up} inert={signing_up}>
            <Divider label="or" />
            <div class="providers">
              {#each providers as provider (provider.id)}
                <Key
                  wide
                  label={`Continue with ${provider.name}`}
                  aria-describedby={`${provider.id}-feedback`}
                  disabled={busy}
                  onclick={yield* choose(provider.id)}
                >
                  <span class="icon" style:--icon={`url("${provider.url}")`} aria-hidden="true"></span>
                </Key>
              {/each}
            </div>
            {#each providers as provider (provider.id)}
              <FeedbackLabel feedback={provider_feedback_of(view, provider.id)} id={`${provider.id}-feedback`} />
            {/each}
            <div class="legal">{@render legal()}</div>
          </div>
          <div class="page" data-side="right" data-shown={signing_up} inert={!signing_up}>
            {#key attempt}
              <SignUp email={value} {creation} />
            {/key}
          </div>
        </div>
      </form>
    </section>
    <section class="page" data-side="right" data-shown={!on_email} inert={on_email} bind:this={code_page}>
      {#if phone_login}
        <div class="code">
          <Phone id={phone_login.request_id} submit={finish_phone} {busy} problem={code_tone === "error"} />
          <Well><button type="button" disabled={busy} onclick={yield* cancel}>Cancel sign-in</button></Well>
        </div>
      {:else}
        <form class="code" method="dialog" novalidate onsubmit={yield* submit_code}>
          <Heading
            title="Two-step verification"
            text={recovery
              ? "Enter one of your saved recovery codes."
              : "Enter the 6-digit code from your authenticator app."}
          />
          <div>
            <Field
              id="signin-code"
              label={recovery ? "Recovery code" : "Authenticator code"}
              name="code"
              inputmode={recovery ? "text" : "numeric"}
              autocomplete={recovery ? "off" : "one-time-code"}
              aria-invalid={code_tone === "error"}
              aria-describedby="signin-code-feedback"
              {busy}
              cancel={busy ? undefined : stop}
              onstop={yield* cancel}
              bind:value={code}
              oninput={on_edit}
              placeholder={recovery ? "xxxx-xxxx-xxxx" : "123456"}
            />
            <FeedbackLabel feedback={code_feedback} id="signin-code-feedback" />
          </div>
          {@render legal()}
        </form>
      {/if}
    </section>
  </div>
</AuthCard>

<style>
  .pages {
    position: relative;
    margin: -6px;
    overflow: clip;
  }

  .pages[data-settled="true"] {
    transition: height 300ms var(--kit-smooth-out);
  }

  .pages > .page {
    padding: 18px;
  }

  .under {
    position: relative;
    margin-top: 12px;
  }

  .page {
    position: absolute;
    inset: 0 0 auto 0;
    opacity: 0;
    filter: blur(3px);
    pointer-events: none;
    transition:
      opacity 250ms var(--kit-smooth-out),
      transform 250ms var(--kit-smooth-out),
      filter 250ms var(--kit-smooth-out);
  }

  .page[data-side="left"] {
    transform: translateX(-8px);
  }

  .page[data-side="right"] {
    transform: translateX(8px);
  }

  .page[data-shown="true"] {
    position: relative;
    opacity: 1;
    filter: none;
    transform: none;
    pointer-events: auto;
  }

  .choices {
    display: flex;
    flex-direction: column;
  }

  .providers {
    display: flex;
    gap: 12px;
    margin-top: 12px;
  }

  .legal {
    margin-top: 32px;
  }

  .code {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .icon {
    width: 16px;
    height: 16px;
    background-color: var(--kit-muted);
    mask: var(--icon) center / contain no-repeat;
  }

  @media (prefers-reduced-motion: reduce) {
    .pages,
    .page {
      transition: none !important;
    }
  }
</style>
