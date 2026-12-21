<script lang="ts" effect>
  import artisan_neo_mono from "@artisanstreet/ui/fonts/artisan-neo-mono/variable.woff2";
  import { Effect, Option } from "effect";
  import { tick } from "svelte";
  import { page } from "$app/state";
  import { VITE_EDITOR_ORIGIN } from "$app/env/public";
  import FeedbackLabel from "../../lib/auth/feedback/feedback.svelte";
  import AuthCard from "../../lib/auth/shell/auth-card.svelte";
  import Button from "../../lib/auth/shell/button.svelte";
  import Divider from "../../lib/auth/shell/divider.svelte";
  import Field from "../../lib/auth/shell/field.svelte";
  import Heading from "../../lib/auth/shell/heading.svelte";
  import Key from "../../lib/auth/shell/key.svelte";
  import Well from "../../lib/auth/shell/well.svelte";
  import google_url from "../../lib/auth/providers/google.svg?url";
  import github_url from "../../lib/auth/providers/github.svg?url";
  import { debug_scenes } from "../../lib/auth/debug/scenes.svelte.ts";
  import { return_url } from "../../lib/auth/return-to.ts";
  import {
    asking_passkey,
    busy_of,
    Door,
    email_feedback,
    passkey_feedback,
    provider_feedback,
    side_of,
  } from "../../lib/auth/sign-in/door.ts";
  import { OauthProblem, provider_problem_of, start_provider, type Provider } from "../../lib/auth/sign-in/oauth.ts";
  import { Scene } from "../../lib/auth/sign-in/scenarios.ts";
  import { checked_email, EmailField, EmailProblem, Feedback, typed_email } from "../../lib/auth/sign-in/view.ts";
  import { CoreApi } from "@artisanstreet/core-client";
  import { sign_in_with_passkey } from "../../lib/auth/passkeys.ts";
  import { Creation, underway } from "../../lib/auth/sign-up/draft.ts";
  import SignUp from "../../lib/auth/sign-up/sign-up.svelte";

  const destination = return_url(
    { site: page.url.origin, editor: VITE_EDITOR_ORIGIN },
    page.url.searchParams.get("return_to"),
  );

  const email_url = "/auth/email" + page.url.search;
  let value = $state("");
  let live: Door = $state.raw(
    Option.match(provider_problem_of(page.url), {
      onNone: () => Door.Ready(),
      onSome: ({ provider, problem }) => Door.ProviderFailed({ provider, problem }),
    }),
  );
  let creation: Creation = $state.raw(Creation.Waiting());
  let generation = 0;

  const scene = $derived(
    Option.fromNullishOr(debug_scenes.current?.scene).pipe(
      Option.filter(Scene.$is("SignIn")),
      Option.map((shown) => shown.door),
    ),
  );
  const door = $derived(Option.getOrElse(scene, () => live));
  const on_login = $derived(side_of(door) === "login");
  const joining = $derived(Door.$is("SignUp")(door));
  const busy = $derived(busy_of(door));
  const email_problem = $derived(email_feedback(door));
  const providers: ReadonlyArray<{ id: Provider; name: string; url: string }> = [
    { id: "google", name: "Google", url: google_url },
    { id: "github", name: "GitHub", url: github_url },
  ];

  let height: number | undefined = $state();
  let settled = $state(false);
  let login_page: HTMLElement | undefined = $state();
  let sign_up_page: HTMLElement | undefined = $state();

  const next_run = Effect.sync(() => (generation += 1));

  const focus_email = Effect.promise(() => tick()).pipe(
    Effect.andThen(Effect.sync(() => document.getElementById("signup-email")?.focus({ preventScroll: true }))),
  );

  const enter = () => window.location.assign(destination);

  const sign_in = Effect.gen(function* () {
    if (busy) return;
    const run = yield* next_run;
    live = Door.AskingPasskey();
    const next = yield* sign_in_with_passkey.pipe(
      Effect.match({ onFailure: () => Door.PasskeyFailed(), onSuccess: () => Door.SignedIn() }),
    );
    if (run !== generation) return;
    live = next;
    if (Door.$is("SignedIn")(next)) enter();
  });

  const ask_email = Effect.gen(function* () {
    yield* next_run;
    creation = Creation.Waiting();
    live = Door.Email({ field: typed_email(value) });
    yield* focus_email;
  });

  const back_to_login = Effect.gen(function* () {
    yield* next_run;
    live = Door.Ready();
  });

  const stop = Effect.suspend(() => (busy ? ask_email : back_to_login));

  const submit_email = Effect.gen(function* () {
    if (busy || joining) return;
    const field = checked_email(value);
    live = Door.Email({ field });
    if (!EmailField.$is("Filled")(field)) return;
    const { email } = field;
    const run = yield* next_run;
    live = Door.Looking({ email });
    const api = yield* CoreApi;
    const next = yield* api.start_signup(email).pipe(
      Effect.match({
        onFailure: () => Door.Email({ field: EmailField.Invalid({ email, problem: EmailProblem.Unchecked() }) }),
        onSuccess: ({ request_id }) => Door.SignUp({ email, request_id }),
      }),
    );
    if (run === generation) live = next;
  });

  const choose = (provider: Provider) =>
    Effect.gen(function* () {
      if (busy) return;
      yield* next_run;
      live = Door.Redirecting({ provider });
      yield* start_provider(provider, destination).pipe(
        Effect.catch(() =>
          Effect.sync(() => {
            live = Door.ProviderFailed({ provider, problem: OauthProblem.Unavailable() });
          }),
        ),
      );
    });

  const on_edit = () => {
    live = Door.Email({ field: typed_email(value) });
  };

  $effect(() => {
    const active = on_login ? login_page : sign_up_page;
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

<svelte:head>
  {#if !on_login}
    <link rel="preload" href={artisan_neo_mono} as="font" type="font/woff2" crossorigin="anonymous" />
  {/if}
</svelte:head>

{#snippet change()}
  <Key label="Change email" onclick={yield* ask_email} />
{/snippet}

{#snippet legal()}
  <Well>
    By continuing, you agree to our
    <a href="/terms">Terms of Service</a> and confirm you have read our
    <a href="/privacy">Privacy Policy</a>.
  </Well>
{/snippet}

<AuthCard padded={false}>
  <div
    class="pages"
    data-settled={settled}
    style:height={height === undefined ? undefined : `${height}px`}
  >
    <section class="page" data-side="left" data-shown={on_login} inert={!on_login} bind:this={login_page}>
      <Heading title="Sign in to Artisan" visually_hidden />
      <Button
        type="button"
        aria-describedby="passkey-feedback"
        disabled={busy}
        working={asking_passkey(door)}
        working_text="Signing you in"
        onclick={yield* sign_in}
      >
        Sign in with a passkey
      </Button>
      <FeedbackLabel feedback={passkey_feedback(door)} id="passkey-feedback" />
      <div class="choices actions">
        <Button type="button" tone="secondary" disabled={busy} onclick={yield* ask_email}>Create an account</Button>
        <Divider label="or" />
        <div class="providers">
          {#each providers as provider (provider.id)}
            <Key
              wide
              label={`Continue with ${provider.name}`}
              aria-describedby="provider-feedback"
              disabled={busy}
              onclick={yield* choose(provider.id)}
            >
              <span class="icon" style:--icon={`url("${provider.url}")`} aria-hidden="true"></span>
            </Key>
          {/each}
        </div>
      </div>
      <FeedbackLabel feedback={provider_feedback(door)} id="provider-feedback" />
      <div class="legacy"><a href={email_url}>Sign in with a legacy email link</a></div>
      <div class="legal">{@render legal()}</div>
    </section>
    <section class="page" data-side="right" data-shown={!on_login} inert={on_login} bind:this={sign_up_page}>
      <form method="dialog" novalidate onsubmit={yield* submit_email}>
        <Heading
          title="Create your account"
          text={joining ? "We sent a 6-digit code to your email." : "Enter your email and we'll send you a 6-digit code."}
        />
        <div class="email">
          <Field
            id="signup-email"
            label="Email"
            name="email"
            type="email"
            required
            autocomplete="email"
            invalid={Feedback.$is("Error")(email_problem)}
            aria-describedby="signup-email-feedback"
            {busy}
            readonly={joining}
            action={!joining}
            onstop={yield* stop}
            back_label="Back to sign-in"
            cancel={joining && !underway(creation) ? change : undefined}
            bind:value
            oninput={on_edit}
            placeholder="you@artisan.email"
          />
          <FeedbackLabel feedback={email_problem} id="signup-email-feedback" />
        </div>
      </form>
      <div class="under">
        <div class="page" data-side="left" data-shown={!joining} inert={joining}>
          <Well>
            By continuing, you agree to our
            <a href="/terms">Terms of Service</a> and confirm you have read our
            <a href="/privacy">Privacy Policy</a>. Already have an account?
            <button type="button" onclick={yield* back_to_login}>Sign in</button>.
          </Well>
        </div>
        <div class="page" data-side="right" data-shown={joining} inert={!joining}>
          {#if Door.$is("SignUp")(door)}
            {#key door.request_id}
              <SignUp
                request_id={door.request_id}
                bind:creation
                onsignedin={enter}
                onexisting={() => {
                  creation = Creation.Waiting();
                  live = Door.KnownEmail();
                }}
              />
            {/key}
          {/if}
        </div>
      </div>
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
    margin-top: 16px;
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

  .actions {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .choices {
    margin-top: 12px;
  }

  .legacy {
    display: flex;
    justify-content: center;
    margin-top: 14px;
    font-size: 13px;
  }

  .legacy a {
    color: inherit;
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .email {
    margin-top: 16px;
  }

  .providers {
    display: flex;
    gap: 12px;
  }

  .legal {
    margin-top: 32px;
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
