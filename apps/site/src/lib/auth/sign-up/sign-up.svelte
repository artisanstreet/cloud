<script lang="ts" effect>
  import { Effect } from "effect";
  import { tick } from "svelte";
  import FeedbackLabel from "../feedback/feedback.svelte";
  import Button from "../shell/button.svelte";
  import Field from "../shell/field.svelte";
  import Otp from "../shell/otp.svelte";
  import Well from "../shell/well.svelte";
  import { Feedback } from "../sign-in/view.ts";
  import { Accounts } from "./accounts.ts";
  import {
    can_create,
    Creation,
    details_done,
    EmailCode,
    name_missing,
    Passkey,
    passkey_label,
    typed_username,
    underway,
    Username,
    username_hint,
    username_unusable,
    type Draft,
  } from "./draft.ts";

  let { email, creation = $bindable() }: { email: string; creation: Creation } = $props();

  let display_name = $state("");
  let username_input = $state("");
  let code_input = $state("");
  let left_name = $state(false);
  let left_username = $state(false);
  let username: Username = $state.raw(Username.Empty());
  let code: EmailCode = $state.raw(EmailCode.Typed({ digits: "" }));
  let passkey: Passkey = $state.raw(Passkey.Missing());
  let passkey_text = $state("Create a passkey");

  const draft: Draft = $derived({ display_name, username, code, passkey });
  const open = $derived(can_create(draft));
  const busy = $derived(underway(creation));
  const code_rejected = $derived(EmailCode.$is("Rejected")(code));
  const passkey_open = $derived(details_done(draft) && Passkey.$is("Missing")(passkey) && !busy);

  const create_text = $derived(
    Creation.$match(creation, {
      Waiting: () => "Create account",
      Creating: () => "Creating your account…",
      Created: () => "Account created",
      Failed: () => "Create account",
    }),
  );

  const create_feedback = $derived(
    Creation.$is("Failed")(creation)
      ? Feedback.Error({ message: "We couldn't create your account. Try again in a moment." })
      : Feedback.None(),
  );

  $effect(() => {
    passkey_text = passkey_label(navigator.userAgent);
  });

  const check_username = Effect.gen(function* () {
    left_username = false;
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

  const make_passkey = Effect.gen(function* () {
    if (!passkey_open) return;
    passkey = Passkey.Asking();
    const accounts = yield* Accounts;
    yield* accounts.create_passkey;
    passkey = Passkey.Ready();
  });

  const reselect_code = Effect.promise(() => tick()).pipe(
    Effect.andThen(
      Effect.sync(() => {
        const input = document.getElementById("signup-code");
        if (input instanceof HTMLInputElement) input.select();
      }),
    ),
  );

  const create_account = Effect.gen(function* () {
    if (!open || busy || !Username.$is("Free")(username) || !EmailCode.$is("Typed")(code)) return;
    const account = { email, code: code.digits, display_name: display_name.trim(), username: username.name };
    creation = Creation.Creating();
    const accounts = yield* Accounts;
    yield* accounts.create(account).pipe(
      Effect.andThen(
        Effect.sync(() => {
          creation = Creation.Created();
        }),
      ),
      Effect.catchTags({
        AccountsUnavailable: () =>
          Effect.sync(() => {
            creation = Creation.Failed();
          }),
        CodeRejected: () =>
          Effect.sync(() => {
            creation = Creation.Waiting();
            code = EmailCode.Rejected();
          }).pipe(Effect.andThen(reselect_code)),
      }),
    );
  });
</script>

<form class="sign-up" method="dialog" novalidate onsubmit={yield* create_account}>
  <div>
    <Otp
      id="signup-code"
      label="Confirm your email"
      name="code"
      invalid={code_rejected}
      hint={code_rejected ? "That code didn't match. Check our latest email." : ""}
      readonly={busy}
      bind:value={code_input}
      oninput={() => (code = EmailCode.Typed({ digits: code_input }))}
    />
  </div>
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
        hint="Up to 80 characters"
        invalid={left_name && name_missing(display_name)}
        {busy}
        bind:value={display_name}
        oninput={() => (left_name = false)}
        onblur={() => (left_name = true)}
        placeholder="Ada Lovelace"
      />
    </div>
    <div>
      <Field
        id="signup-username"
        label="Username"
        named
        lead="@"
        action={false}
        name="username"
        autocomplete="off"
        autocapitalize="none"
        spellcheck={false}
        maxlength={32}
        hint={username_hint(username_input, username)}
        invalid={left_username && username_unusable(username)}
        {busy}
        bind:value={username_input}
        oninput={yield* check_username}
        onblur={() => (left_username = true)}
        placeholder="ada"
      />
    </div>
  </div>
  <div class="actions">
    <Button type="button" tone="secondary" disabled={!passkey_open} onclick={yield* make_passkey}>{passkey_text}</Button>
    <div>
      <Button type="submit" tone={open ? "horizon" : "secondary"} disabled={!open || busy} aria-busy={busy}>{create_text}</Button>
      <FeedbackLabel feedback={create_feedback} id="signup-feedback" />
    </div>
  </div>
  <Well>
    By creating an account, you agree to our <a href="/terms">Terms of Service</a> and confirm you have read our
    <a href="/privacy">Privacy Policy</a>.
  </Well>
</form>

<style>
  .sign-up,
  .actions {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .actions {
    gap: 12px;
  }

  .names {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
</style>
