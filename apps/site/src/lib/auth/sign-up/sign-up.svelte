<script lang="ts" effect>
  import { Effect, Result } from "effect";
  import { ApiFailure, CoreApi, type PasskeyRegisterOptionsResp } from "@artisanstreet/core-client";
  import { tick } from "svelte";
  import FeedbackLabel from "../feedback/feedback.svelte";
  import Button from "../shell/button.svelte";
  import Field from "../shell/field.svelte";
  import Otp from "../shell/otp.svelte";
  import Well from "../shell/well.svelte";
  import { Feedback } from "../sign-in/view.ts";
  import { create_passkey } from "../passkeys.ts";
  import {
    can_create,
    Creation,
    details_done,
    EmailCode,
    name_missing,
    Passkey,
    RegistrationFailure,
    SubmissionFailure,
    registration_failure,
    submission_failure,
    typed_username,
    underway,
    Username,
    username_hint,
    username_refused,
    username_unusable,
    type Draft,
  } from "./draft.ts";

  let {
    request_id,
    creation = $bindable(),
    onsignedin,
    onexisting,
  }: {
    request_id: string;
    creation: Creation;
    onsignedin: () => void;
    onexisting: () => void;
  } = $props();

  let display_name = $state("");
  let username_input = $state("");
  let code_input = $state("");
  let left_name = $state(false);
  let left_username = $state(false);
  let username: Username = $state.raw(Username.Empty());
  let code: EmailCode = $state.raw(EmailCode.Typed({ digits: "" }));
  let passkey: Passkey = $state.raw(Passkey.Missing());
  const draft: Draft = $derived({ display_name, username, code, passkey });
  const open = $derived(can_create(draft));
  const busy = $derived(underway(creation));
  const code_rejected = $derived(EmailCode.$is("Rejected")(code));
  const verified = $derived(!Passkey.$is("Missing")(passkey));
  const passkey_open = $derived(details_done(draft) && (Passkey.$is("Missing")(passkey) || Passkey.$is("Retry")(passkey)) && !busy);
  const passkey_text = $derived(Passkey.$is("Ready")(passkey) ? "Passkey created" : "Create a passkey");

  const code_feedback = $derived(
    code_rejected ? Feedback.Error({ message: "That code didn't match. Check our latest email." }) : Feedback.None(),
  );
  const username_feedback = $derived(
    username_refused(username) || Username.$is("Taken")(username)
      ? Feedback.Error({ message: "That username is taken." })
      : Username.$is("Unchecked")(username)
        ? Feedback.Error({ message: "We couldn’t check this username. Edit it to try again." })
        : Feedback.None(),
  );
  const create_feedback = $derived(
    Passkey.$is("Expired")(passkey)
      ? Feedback.Error({ message: "This request has expired. Choose Change email to get a new code." })
      : Passkey.$is("Retry")(passkey)
        ? Feedback.Error({ message: "Your passkey wasn’t saved. Try again with your device or password manager." })
        : Creation.$is("Failed")(creation)
          ? Feedback.Error({ message: "We couldn’t complete your request. Please try again." })
          : Feedback.None(),
  );

  const check_username = Effect.gen(function* () {
    yield* Effect.promise(() => tick());
    left_username = false;
    const typed = typed_username(username_input);
    username = typed;
    if (!Username.$is("Checking")(typed)) return;
    const { name } = typed;
    if (verified) {
      username = Username.Free({ name });
      return;
    }
    yield* Effect.sleep("300 millis");
    if (username !== typed) return;
    const api = yield* CoreApi;
    const result = yield* api.signup_username(request_id, name).pipe(Effect.result);
    if (username !== typed) return;
    if (Result.isFailure(result)) {
      username = Username.Unchecked();
      if (result.failure instanceof ApiFailure && result.failure.status === 410) passkey = Passkey.Expired();
      return;
    }
    username = result.success.available ? Username.Free({ name }) : Username.Taken({ name });
  });

  const select_field = (id: string) =>
    Effect.promise(() => tick()).pipe(
      Effect.andThen(
        Effect.sync(() => {
          const input = document.getElementById(id);
          if (input instanceof HTMLInputElement) input.select();
        }),
      ),
    );

  const expired = Effect.sync(() => {
    passkey = Passkey.Expired();
    creation = Creation.Waiting();
  });
  const failed = Effect.sync(() => {
    creation = Creation.Failed();
  });
  const reject_code = Effect.gen(function* () {
    code = EmailCode.Rejected();
    code_input = "";
    yield* select_field("signup-code");
  });

  const prompt = (options: PasskeyRegisterOptionsResp) =>
    Effect.gen(function* () {
      passkey = Passkey.Asking({ options });
      const next = yield* create_passkey(options).pipe(
        Effect.match({
          onSuccess: (credential) => Passkey.Ready({ request_id: options.request_id, credential }),
          onFailure: () => Passkey.Retry({ options }),
        }),
      );
      passkey = next;
      creation = Creation.Waiting();
    });

  const make_passkey = Effect.gen(function* () {
    if (!passkey_open || !EmailCode.$is("Typed")(code)) return;
    creation = Creation.SettingUp();
    if (Passkey.$is("Retry")(passkey)) return yield* prompt(passkey.options);
    passkey = Passkey.Verifying();
    const api = yield* CoreApi;
    const result = yield* api.signup_options({ request_id, code: code.digits, display_name: display_name.trim() }).pipe(Effect.result);
    if (Result.isSuccess(result)) return yield* prompt(result.success);
    creation = Creation.Waiting();
    passkey = Passkey.Missing();
    yield* RegistrationFailure.$match(registration_failure(result.failure), {
      WrongCode: () => reject_code,
      Existing: () => Effect.sync(onexisting),
      Expired: () => expired,
      Retry: () => failed,
    });
  });

  const create_account = Effect.gen(function* () {
    if (!open || busy || !Username.$is("Free")(username) || !Passkey.$is("Ready")(passkey)) return;
    const { name } = username;
    creation = Creation.Creating();
    const api = yield* CoreApi;
    const result = yield* api.finish_signup({
      username: name,
      request_id: passkey.request_id,
      credential: passkey.credential,
    }).pipe(Effect.result);
    if (Result.isSuccess(result)) {
      creation = Creation.Created();
      return yield* Effect.sync(onsignedin);
    }
    yield* SubmissionFailure.$match(submission_failure(result.failure), {
      UsernameTaken: () => Effect.gen(function* () {
        creation = Creation.Waiting();
        username = Username.Refused({ name });
        yield* select_field("signup-username");
      }),
      Existing: () => Effect.sync(onexisting),
      Expired: () => expired,
      Retry: () => failed,
    });
  });
</script>

<form class="sign-up" method="dialog" novalidate onsubmit={yield* create_account}>
  <div>
    <Otp
      id="signup-code"
      label="Confirm your email"
      name="code"
      invalid={code_rejected}
      aria-describedby="signup-code-feedback"
      readonly={busy || verified}
      bind:value={() => code_input, (digits) => {
        code_input = digits;
        code = EmailCode.Typed({ digits });
      }}
    />
    <FeedbackLabel feedback={code_feedback} id="signup-code-feedback" />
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
        readonly={verified}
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
        invalid={username_refused(username) || (left_username && username_unusable(username))}
        {busy}
        bind:value={username_input}
        oninput={yield* check_username}
        onblur={() => (left_username = true)}
        placeholder="ada"
      />
      <FeedbackLabel feedback={username_feedback} id="signup-username-feedback" />
    </div>
  </div>
  <div class="actions">
    <Button type="button" tone="secondary" disabled={!passkey_open} working={Creation.$is("SettingUp")(creation)} working_text="Creating a passkey" onclick={yield* make_passkey}>{passkey_text}</Button>
    <div>
      <Button type="submit" tone={open ? "horizon" : "secondary"} disabled={!open || busy} working={Creation.$is("Creating")(creation)} working_text="Creating your account">Create account</Button>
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
