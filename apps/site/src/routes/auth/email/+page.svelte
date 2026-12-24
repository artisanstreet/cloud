<script lang="ts" effect>
  import { VITE_EDITOR_ORIGIN } from "$app/env/public";
  import { page } from "$app/state";
  import { Effect, Option } from "effect";
  import { SecondFactor } from "@artisanstreet/core-client";
  import { return_url } from "../../../lib/auth/return-to.ts";
  import AuthCard from "../../../lib/auth/shell/auth-card.svelte";
  import Button from "../../../lib/auth/shell/button.svelte";
  import Field from "../../../lib/auth/shell/field.svelte";
  import Heading from "../../../lib/auth/shell/heading.svelte";
  import FeedbackLabel from "../../../lib/auth/feedback/feedback.svelte";
  import TwoStep from "../../../lib/auth/sign-in/two-step.svelte";
  import { Way } from "../../../lib/auth/sign-in/two-step.ts";
  import { abandon, complete, edited, failure_message, finish_problem_of, Flow, requires_factor, sign_in } from "../../../lib/auth/sign-in/flow.ts";
  import { checked_email, EmailField, email_problem_message, Feedback } from "../../../lib/auth/sign-in/view.ts";

  const destination = return_url(
    { site: page.url.origin, editor: VITE_EDITOR_ORIGIN },
    page.url.searchParams.get("return_to"),
  );
  const back = "/auth" + page.url.search;
  let email = $state("");
  let field = $state.raw<EmailField>(EmailField.Empty());
  let flow = $state.raw<Flow>(Flow.Idle());
  let generation = 0;
  const waiting = $derived(Flow.$is("Waiting")(flow));
  const sending = $derived(Flow.$is("Sending")(flow));
  const finishing = $derived(Flow.$is("Finishing")(flow) || Flow.$is("SignedIn")(flow));
  const feedback = $derived(
    EmailField.$is("Invalid")(field)
      ? Feedback.Error({ message: email_problem_message(field.problem) })
      : Option.match(failure_message(flow), {
          onNone: () => Feedback.None(),
          onSome: (message) => Feedback.Error({ message }),
        }),
  );

  const emit = (run: number) => (next: Flow) =>
    Effect.gen(function* () {
      if (generation !== run) return;
      flow = next;
      if (Flow.$is("SignedIn")(next)) yield* Effect.sync(() => window.location.assign(next.destination));
    });

  const send = Effect.gen(function* () {
    if (waiting || sending || finishing) return;
    field = checked_email(email);
    if (EmailField.$is("Filled")(field)) yield* sign_in(field.email, destination, emit(++generation));
  });

  const finish = (factor: SecondFactor) => Effect.gen(function* () {
    if (Flow.$is("Approved")(flow)) yield* complete(flow.login, factor, destination, emit(generation));
  });

  const cancel = Effect.gen(function* () {
    generation += 1;
    yield* abandon(flow);
    flow = Flow.Idle();
  });
</script>

<AuthCard>
  {#if Flow.$is("Approved")(flow) || Flow.$is("Finishing")(flow)}
    {#if requires_factor(flow.login)}
    <TwoStep
      request={flow.login.request_id}
      start={flow.login.phone ? Way.Phone() : Way.Authenticator()}
      busy={finishing}
      problem={finish_problem_of(flow)}
      submit={finish}
    />
    {:else}
      <Heading title="Sign-in approved" />
      <Button type="button" working={finishing} working_text="Signing you in" onclick={yield* finish(SecondFactor.None())}>Continue</Button>
      <FeedbackLabel id="finish-feedback" {feedback} />
    {/if}
  {:else if waiting}
    <Heading title="Check your email" text={"Open the message sent to " + email.trim() + ". If email sign-in is still enabled, approve the link to continue."} />
    <Button type="button" tone="secondary" onclick={yield* cancel}>Change email</Button>
  {:else}
    <Heading title="Sign in by email" text="For existing accounts that still use email links. Adding a passkey turns email sign-in off." />
    <form method="dialog" novalidate onsubmit={yield* send}>
      <Field
        id="signin-email"
        name="email"
        type="email"
        label="Email"
        placeholder="you@artisan.email"
        autocomplete="email"
        bind:value={email}
        busy={sending || finishing}
        invalid={Feedback.$is("Error")(feedback)}
        oninput={() => {
          field = EmailField.Empty();
          flow = edited(flow);
        }}
        aria-describedby="email-feedback"
      />
      <FeedbackLabel id="email-feedback" {feedback} />
    </form>
  {/if}
  <Button tone="secondary" href={back}>Other ways to sign in</Button>
</AuthCard>
