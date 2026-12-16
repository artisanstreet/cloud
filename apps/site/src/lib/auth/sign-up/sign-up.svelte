<script lang="ts" effect>
  import { Effect } from "effect";
  import "@artisanstreet/ui/secondary-button.css";
  import FeedbackLabel from "../feedback/feedback.svelte";
  import Field from "../shell/field.svelte";
  import Heading from "../shell/heading.svelte";
  import { tone_of } from "../sign-in/view.ts";
  import { Accounts } from "./accounts.ts";
  import CreateButton from "./create-button.svelte";
  import Mark from "./mark.svelte";
  import {
    can_create,
    code_feedback,
    Creation,
    details_done,
    EmailCode,
    Passkey,
    passkey_label,
    typed_code,
    typed_username,
    Username,
    username_feedback,
    type Draft,
  } from "./draft.ts";

  let { email, shown, creation }: { email: string; shown: boolean; creation: Creation } = $props();

  let display_name = $state("");
  let username_input = $state("");
  let code_input = $state("");
  let username: Username = $state.raw(Username.Empty());
  let code: EmailCode = $state.raw(EmailCode.Typing());
  let passkey: Passkey = $state.raw(Passkey.Missing());
  let passkey_text = $state("Create a passkey");

  const draft: Draft = $derived({ display_name, username, code, passkey });
  const details = $derived(details_done(draft));
  const open = $derived(can_create(draft));
  const busy = $derived(!Creation.$is("Waiting")(creation));
  const asking = $derived(Passkey.$is("Asking")(passkey));
  const passkey_ready = $derived(Passkey.$is("Ready")(passkey));

  const username_problem = $derived(username_feedback(username));
  const code_problem = $derived(code_feedback(code));

  const create_text = $derived(
    Creation.$match(creation, {
      Waiting: () => "Create account",
      Creating: () => "Creating your account…",
      Created: () => "Account created",
    }),
  );

  $effect(() => {
    passkey_text = passkey_label(navigator.userAgent);
  });

  const check_username = Effect.gen(function* () {
    const typed = typed_username(username_input);
    username = typed;
    if (!Username.$is("Checking")(typed)) return;
    yield* Effect.sleep("300 millis");
    if (username !== typed) return;
    const accounts = yield* Accounts;
    const free = yield* accounts.username_free(typed.name);
    if (username !== typed) return;
    username = free ? Username.Free({ name: typed.name }) : Username.Taken({ name: typed.name });
  });

  const check_code = Effect.gen(function* () {
    const typed = typed_code(code_input);
    code = typed;
    if (!EmailCode.$is("Checking")(typed)) return;
    const accounts = yield* Accounts;
    const confirmed = yield* accounts.confirm_code(email, typed.code);
    if (code !== typed) return;
    code = confirmed ? EmailCode.Confirmed({ code: typed.code }) : EmailCode.Rejected();
  });

  const make_passkey = Effect.gen(function* () {
    if (!details || !Passkey.$is("Missing")(passkey)) return;
    passkey = Passkey.Asking();
    const accounts = yield* Accounts;
    yield* accounts.create_passkey;
    passkey = Passkey.Ready();
  });
</script>

<div class="sign-up" data-shown={shown}>
  <div class="line" style:--line="0">
    <Heading title="You're new here. Let's make your account" text="No account uses that email yet. We sent it a 6-digit code." />
  </div>
  <div class="line pair" style:--line="1">
    <div>
      <label for="signup-name">Display name</label>
      <Field
        id="signup-name"
        label="Display name"
        captioned
        action={false}
        name="name"
        autocomplete="name"
        maxlength={80}
        {busy}
        bind:value={display_name}
        placeholder="Ada Lovelace"
      />
    </div>
    <div>
      <label for="signup-username">Username</label>
      <Field
        id="signup-username"
        label="Username"
        captioned
        action={false}
        name="username"
        autocomplete="off"
        autocapitalize="none"
        spellcheck={false}
        maxlength={32}
        aria-invalid={tone_of(username_problem) === "error"}
        aria-describedby="signup-username-feedback"
        {busy}
        bind:value={username_input}
        oninput={yield* check_username}
        placeholder="ada"
      >
        {#snippet trailing()}
          <Mark state={Username.$is("Checking")(username) ? "working" : Username.$is("Free")(username) ? "done" : "none"} />
        {/snippet}
      </Field>
    </div>
  </div>
  <FeedbackLabel feedback={username_problem} id="signup-username-feedback" />
  <div class="line code" style:--line="2">
    <label for="signup-code">Code from your email</label>
    <Field
      id="signup-code"
      label="Code from your email"
      captioned
      action={false}
      name="code"
      spaced
      inputmode="numeric"
      autocomplete="one-time-code"
      maxlength={6}
      aria-invalid={tone_of(code_problem) === "error"}
      aria-describedby="signup-code-feedback"
      busy={busy || EmailCode.$is("Confirmed")(code)}
      bind:value={code_input}
      oninput={yield* check_code}
      placeholder="123456"
    >
      {#snippet trailing()}
        <Mark state={EmailCode.$is("Checking")(code) ? "working" : EmailCode.$is("Confirmed")(code) ? "done" : "none"} />
      {/snippet}
    </Field>
    <FeedbackLabel feedback={code_problem} id="signup-code-feedback" />
  </div>
  <div class="line actions" style:--line="3">
    <button
      type="button"
      class="passkey secondary-button"
      disabled={!details || asking || passkey_ready || busy}
      data-ready={passkey_ready}
      onclick={yield* make_passkey}
    >
      <Mark state={asking ? "working" : passkey_ready ? "done" : "none"} />
      <span>{passkey_ready ? "Passkey ready" : asking ? "Waiting for your device…" : passkey_text}</span>
    </button>
    <CreateButton {open} label={create_text} working={busy} />
  </div>
  <p class="line legal" style:--line="4">
    By creating an account, you agree to our <a href="/terms">Terms of Service</a> and confirm you have read our
    <a href="/privacy">Privacy Policy</a>.
  </p>
</div>

<style>
  .sign-up {
    padding-top: var(--sp-4);
  }

  .line {
    opacity: 0;
    filter: blur(3px);
    transform: translateY(12px);
    transition:
      opacity var(--duration-quick) ease-out,
      filter var(--duration-quick) ease-out,
      transform var(--duration-quick) ease-out;
  }

  [data-shown="true"] .line {
    opacity: 1;
    filter: blur(0);
    transform: translateY(0);
    transition-duration: 420ms;
    transition-timing-function: var(--ease-smooth-out);
    transition-delay: calc(140ms + var(--line) * 55ms);
  }

  .pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--sp-3);
    margin-top: var(--sp-4);
  }

  .code {
    margin-top: var(--sp-3);
  }

  label {
    display: block;
    margin-bottom: var(--sp-1);
    font-size: 0.75rem;
    line-height: 1rem;
    color: var(--ink-dim);
  }

  .actions {
    display: flex;
    flex-direction: column;
    gap: var(--sp-3);
    margin-top: var(--sp-4);
  }

  .passkey {
    --secondary-button-radius: var(--field-radius);
    --secondary-button-height: var(--field-height);
    width: 100%;
  }

  .passkey > :global(.mark[data-state="none"]) {
    display: none;
  }

  .passkey[data-ready="true"]:disabled {
    color: var(--ink);
  }

  .legal {
    margin: var(--sp-4) 0 0;
    font-size: 0.75rem;
    line-height: 1.125rem;
    color: var(--ink-dim);
  }

  .legal a,
  .legal a:visited {
    color: var(--sky-accent);
  }

  @media (prefers-reduced-motion: reduce) {
    .line {
      transition: none !important;
    }
  }
</style>
