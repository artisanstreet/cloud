<script lang="ts" effect>
  import { Effect, Option } from "effect";
  import { tick, untrack } from "svelte";
  import { CoreApi, SecondFactor } from "@artisanstreet/core-client";
  import FeedbackLabel from "../feedback/feedback.svelte";
  import Button from "../shell/button.svelte";
  import Cells from "../shell/cells.svelte";
  import Divider from "../shell/divider.svelte";
  import Field from "../shell/field.svelte";
  import Heading from "../shell/heading.svelte";
  import Otp from "../shell/otp.svelte";
  import { FinishProblem } from "./flow.ts";
  import { load_secret } from "./storage.ts";
  import {
    code_length,
    factor_of,
    other_ways,
    phone_step_of,
    PhoneStep,
    recovery_length,
    rejected_message,
    still_asking,
    Way,
    way_label,
  } from "./two-step.ts";
  import { Feedback } from "./view.ts";

  let {
    request,
    secret,
    start,
    busy,
    problem,
    submit,
  }: {
    request: string;
    secret?: string;
    start: Way;
    busy: boolean;
    problem: Option.Option<FinishProblem>;
    submit: (factor: SecondFactor) => Effect.Effect<void, never, CoreApi>;
  } = $props();

  const input_id = "two-step-code";

  let way: Way = $state.raw(untrack(() => start));
  let step: PhoneStep = $state.raw(PhoneStep.Requesting());
  let has_authenticator = $state(false);
  let code = $state("");
  let edited = $state(false);

  const factor = $derived(factor_of(way, code));
  const open = $derived(Option.isSome(factor));
  const others = $derived(other_ways(way, { phone: Way.$is("Phone")(start), authenticator: has_authenticator }));
  const shown_problem = $derived(edited ? Option.none<FinishProblem>() : problem);
  const rejected = $derived(Option.exists(shown_problem, FinishProblem.$is("CodeRejected")));
  const code_feedback = $derived(rejected ? Feedback.Error({ message: rejected_message(way) }) : Feedback.None());
  const service_feedback = $derived(
    Option.match(Option.filter(shown_problem, FinishProblem.$is("Failed")), {
      onNone: () => Feedback.None(),
      onSome: ({ message }) => Feedback.Error({ message }),
    }),
  );

  const on_edit = () => {
    edited = true;
  };

  const focus_code = Effect.promise(() => tick()).pipe(
    Effect.andThen(Effect.sync(() => document.getElementById(input_id)?.focus())),
  );

  const change = (next: Way) =>
    Effect.gen(function* () {
      edited = true;
      code = "";
      way = next;
      yield* focus_code;
    });

  const send = Effect.gen(function* () {
    if (busy || Option.isNone(factor)) return;
    edited = false;
    yield* submit(factor.value);
    if (!rejected) return;
    code = "";
    yield* focus_code;
  });

  const ask_phone = Effect.gen(function* () {
    if (busy || !Way.$is("Phone")(way) || !still_asking(step) || document.hidden) return;
    const api = yield* CoreApi;
    const proof = secret ?? Option.getOrNull(yield* load_secret(request));
    if (proof === null) {
      step = PhoneStep.Unreachable();
      return;
    }
    const { active } = yield* api.phone_sign_in(request, proof);
    step = phone_step_of(active);
    has_authenticator = active?.totp_enabled ?? has_authenticator;
    if (!PhoneStep.$is("Approved")(step) || !Way.$is("Phone")(way) || busy) return;
    edited = false;
    yield* submit(SecondFactor.Phone({ id: step.id }));
  }).pipe(
    Effect.catch(() =>
      Effect.sync(() => {
        step = PhoneStep.Unreachable();
      }),
    ),
  );

  yield* Effect.forever(
    Effect.gen(function* () {
      yield* ask_phone;
      yield* Effect.sleep(2000);
    }),
  );
</script>

{#snippet waiting(label: string)}
  <Button type="button" working working_text={label}>{label}</Button>
{/snippet}

{#snippet to_sign_in()}
  <Button href="/auth" tone="secondary">Back to sign-in</Button>
{/snippet}

{#if Way.$is("Phone")(way)}
  {#if Option.isSome(shown_problem)}
    <Heading
      title="Your phone couldn't sign you in"
      text={FinishProblem.$is("Failed")(shown_problem.value) ? shown_problem.value.message : rejected_message(way)}
      alert
    />
    {@render to_sign_in()}
  {:else if PhoneStep.$is("Declined")(step)}
    <Heading title="Sign-in declined" text="Your phone turned this sign-in down." alert />
    {@render to_sign_in()}
  {:else if PhoneStep.$is("Expired")(step)}
    <Heading title="This request has expired" text="Your phone didn't answer in time." alert />
    {@render to_sign_in()}
  {:else if PhoneStep.$is("Approved")(step)}
    <Heading title="Approve on your phone" text="Your phone approved this sign-in." />
    {@render waiting("Signing you in")}
  {:else if PhoneStep.$is("Waiting")(step)}
    <Heading
      title="Approve on your phone"
      text={`Open Artisan Passwords on ${step.device} and approve if it shows this code.`}
    />
    <div role="img" aria-label={`Code ${step.code}`}>
      <Cells value={step.code} length={recovery_length} />
    </div>
    {@render waiting("Waiting for your phone")}
  {:else if PhoneStep.$is("Unreachable")(step)}
    <Heading title="Approve on your phone" text="We can't reach the account service. Check your connection." />
    {@render waiting("Trying again")}
  {:else}
    <Heading title="Approve on your phone" text="We're sending a request to your phone." />
    {@render waiting("Asking your phone")}
  {/if}
{:else}
  <Heading
    title="Two-step verification"
    text={Way.$match(way, {
      Phone: () => "",
      Authenticator: () => "Enter the 6-digit code from your authenticator app.",
      Recovery: () => "Enter one of your saved recovery codes.",
      PhoneRecovery: () =>
        "This turns off phone approval and disconnects the phone from sync. You can link it again in Passwords.",
    })}
  />
  <form method="dialog" novalidate onsubmit={yield* send}>
    <div>
      {#if Way.$is("PhoneRecovery")(way)}
        <Field
          id={input_id}
          label="Recovery code"
          named
          action={false}
          type="password"
          autocomplete="off"
          aria-describedby="two-step-feedback"
          invalid={rejected}
          {busy}
          bind:value={code}
          oninput={on_edit}
          placeholder="AST-PHONE-…"
        />
      {:else if Way.$is("Recovery")(way)}
        <Otp
          id={input_id}
          label="Recovery code"
          length={recovery_length}
          digits={false}
          aria-describedby="two-step-feedback"
          invalid={rejected}
          readonly={busy}
          bind:value={code}
          oninput={on_edit}
        />
      {:else}
        <Otp
          id={input_id}
          label="Authenticator code"
          length={code_length}
          aria-describedby="two-step-feedback"
          invalid={rejected}
          readonly={busy}
          bind:value={code}
          oninput={on_edit}
        />
      {/if}
      <FeedbackLabel feedback={code_feedback} id="two-step-feedback" />
    </div>
    <div>
      <Button
        type="submit"
        tone={open ? "horizon" : "secondary"}
        disabled={!open}
        working={busy}
        working_text="Signing you in"
      >
        Sign in
      </Button>
      <FeedbackLabel feedback={service_feedback} id="two-step-service" />
    </div>
  </form>
{/if}
{#if others.length > 0}
  <Divider label="or" />
  <div class="others">
    {#each others as other (other._tag)}
      <Button type="button" tone="secondary" disabled={busy} onclick={yield* change(other)}>{way_label(other)}</Button>
    {/each}
  </div>
{/if}

<style>
  form {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .others {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
</style>
