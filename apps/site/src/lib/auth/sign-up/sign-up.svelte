<script lang="ts" effect>
  import { Effect } from "effect";
  import FeedbackLabel from "../feedback/feedback.svelte";
  import Button from "../shell/button.svelte";
  import Field from "../shell/field.svelte";
  import Heading from "../shell/heading.svelte";
  import Otp from "../shell/otp.svelte";
  import Well from "../shell/well.svelte";
  import { tone_of } from "../sign-in/view.ts";
  import { Accounts } from "./accounts.ts";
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

  let { email, creation }: { email: string; creation: Creation } = $props();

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

<div class="sign-up">
  <Heading title="You’re new here. Let’s make your account" text="No account uses that email yet. We sent it a 6-digit code." />
  <div>
    <div class="names">
      <div>
        <Field
          id="signup-name"
          label="Display name"
          named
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
        <Field
          id="signup-username"
          label="Username"
          named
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
        />
      </div>
    </div>
    <FeedbackLabel feedback={username_problem} id="signup-username-feedback" />
  </div>
  <div>
    <Otp
      id="signup-code"
      label="Code from your email"
      name="code"
      aria-invalid={tone_of(code_problem) === "error"}
      aria-describedby="signup-code-feedback"
      readonly={busy || EmailCode.$is("Confirmed")(code)}
      bind:value={code_input}
      oninput={yield* check_code}
    />
    <FeedbackLabel feedback={code_problem} id="signup-code-feedback" />
  </div>
  <div class="actions">
    <Button type="button" tone="secondary" disabled={!details || asking || passkey_ready || busy} onclick={yield* make_passkey}>
      {#if passkey_ready}
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5l10 -10" /></svg>
      {/if}
      {passkey_ready ? "Passkey ready" : asking ? "Waiting for your device…" : passkey_text}
    </Button>
    <Button type="submit" tone={open ? "horizon" : "secondary"} disabled={!open || busy} aria-busy={busy}>{create_text}</Button>
  </div>
  <Well>
    By creating an account, you agree to our <a href="/terms">Terms of Service</a> and confirm you have read our
    <a href="/privacy">Privacy Policy</a>.
  </Well>
</div>

<style>
  .sign-up,
  .actions {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .sign-up {
    padding-top: 4px;
  }

  .actions {
    gap: 12px;
  }

  .names {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  svg {
    width: 15px;
    height: 15px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
