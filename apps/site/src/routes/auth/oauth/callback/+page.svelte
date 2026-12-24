<script lang="ts" effect>
  import { Effect, Option } from "effect";
  import type { SecondFactor } from "@artisanstreet/core-client";
  import { page } from "$app/state";
  import { friendly_error } from "../../../../lib/auth/sign-in/messages.ts";
  import { finish_problem } from "../../../../lib/auth/sign-in/flow.ts";
  import TwoStep from "../../../../lib/auth/sign-in/two-step.svelte";
  import { Way } from "../../../../lib/auth/sign-in/two-step.ts";
  import { Feedback } from "../../../../lib/auth/sign-in/view.ts";
  import { name_missing } from "../../../../lib/auth/sign-up/draft.ts";
  import {
    Callback,
    exchange,
    finish_second_factor,
    finish_signup,
    FlowLost,
    Landing,
    leave_for,
    OauthProblem,
    provider_names,
    provider_return_of,
    ProviderReturn,
    recall,
    type PendingFlow,
    type Profile,
  } from "../../../../lib/auth/sign-in/oauth.ts";
  import { Back, back_of, leave_for_editor, recall_handoff, Setback } from "../../../../lib/auth/desktop/handoff.ts";
  import FeedbackLabel from "../../../../lib/auth/feedback/feedback.svelte";
  import AuthCard from "../../../../lib/auth/shell/auth-card.svelte";
  import Button from "../../../../lib/auth/shell/button.svelte";
  import Field from "../../../../lib/auth/shell/field.svelte";
  import Heading from "../../../../lib/auth/shell/heading.svelte";
  import Well from "../../../../lib/auth/shell/well.svelte";

  let name = $state("");
  let left_name = $state(false);

  const left = (destination: string) => leave_for(destination).pipe(Effect.as(Callback.Working()));

  const back = (setback: Setback, stay: Callback) =>
    recall_handoff.pipe(
      Effect.flatMap((handoff) =>
        Back.$match(back_of(handoff, setback), {
          SignIn: ({ url }) => left(url),
          Editor: ({ url }) => leave_for_editor(url).pipe(Effect.as(Callback.Working())),
          Stay: () => Effect.succeed(stay),
        }),
      ),
    );

  const provider_back = (pending: PendingFlow, problem: OauthProblem) =>
    back(Setback.Provider({ provider: pending.provider, problem }), Callback.Working());

  const land = (pending: PendingFlow) =>
    Landing.$match({
      Enter: ({ destination }) => left(destination),
      Back: ({ problem }) => provider_back(pending, problem),
      SecondFactor: ({ phone = false }) =>
        Effect.succeed(Callback.SecondFactor({ pending, phone, problem: Option.none(), verifying: false })),
      Signup: ({ profile }) =>
        Effect.sync(() => {
          name = profile.display_name;
          return Callback.Signup({ pending, profile, error: Option.none(), creating: false });
        }),
    });

  const arrive = Effect.gen(function* () {
    const pending = yield* recall;
    return yield* ProviderReturn.$match(provider_return_of(page.url), {
      Code: ({ code, state }) => exchange(pending, code, state).pipe(Effect.flatMap(land(pending))),
      Refused: () => provider_back(pending, OauthProblem.Denied()),
      Malformed: () => Effect.fail(new FlowLost()),
    });
  }).pipe(
    Effect.catchTag("FlowLost", () => back(Setback.Lost(), Callback.Lost())),
    Effect.catch((failure) => back(Setback.Failed(), Callback.Failed({ message: friendly_error(failure) }))),
  );

  let view: Callback = $state(Callback.Working());
  view = yield* arrive;

  const verify = (factor: SecondFactor) =>
    Effect.suspend(() => {
      if (!Callback.$is("SecondFactor")(view) || view.verifying) return Effect.void;
      const { pending, phone } = view;
      view = Callback.SecondFactor({ pending, phone, problem: Option.none(), verifying: true });
      return finish_second_factor(pending, factor).pipe(
        Effect.catch((failure) =>
          Effect.sync(() => {
            const problem = Option.some(finish_problem(failure, factor));
            view = Callback.SecondFactor({ pending, phone, problem, verifying: false });
          }),
        ),
      );
    });

  const create = (pending: PendingFlow, profile: Profile) =>
    Effect.gen(function* () {
      view = Callback.Signup({ pending, profile, error: Option.none(), creating: true });
      yield* finish_signup(pending, name);
    }).pipe(
      Effect.catch((failure) =>
        Effect.sync(() => {
          view = Callback.Signup({ pending, profile, error: Option.some(friendly_error(failure)), creating: false });
        }),
      ),
    );

  const submit_signup = Effect.suspend(() =>
    Callback.$is("Signup")(view) && !view.creating && !name_missing(name) ? create(view.pending, view.profile) : Effect.void,
  );

  const feedback_of = (error: Option.Option<string>) =>
    Option.match(error, { onNone: () => Feedback.None(), onSome: (message) => Feedback.Error({ message }) });
</script>

<svelte:head>
  <title>Signing in | Artisan Street</title>
</svelte:head>

{#snippet to_sign_in()}
  <Button href="/auth" tone="secondary">Back to sign-in</Button>
{/snippet}

<AuthCard>
  {#if Callback.$is("Working")(view)}
    <Heading title="Finishing sign-in" text="This only takes a moment." />
    <Button type="button" working working_text="Signing you in">Sign in</Button>
  {:else if Callback.$is("SecondFactor")(view)}
    <TwoStep
      request={view.pending.flow_id}
      secret={view.pending.flow_secret}
      start={view.phone ? Way.Phone() : Way.Authenticator()}
      busy={view.verifying}
      problem={view.problem}
      submit={verify}
    />
  {:else if Callback.$is("Signup")(view)}
    {@const avatar = view.profile.avatar_url}
    {@const open = !name_missing(name)}
    <Heading title="Create your account" text={`${provider_names[view.pending.provider]} confirmed your email.`}>
      {#snippet leading()}
        {#if avatar !== null}
          <img class="avatar" src={avatar} alt="" width="36" height="36" />
        {/if}
      {/snippet}
    </Heading>
    <form method="dialog" novalidate onsubmit={yield* submit_signup}>
      <div>
        <Field id="callback-email" label="Email" named action={false} type="email" readonly value={view.profile.email} />
      </div>
      <div>
        <Field
          id="callback-name"
          label="Display name"
          named
          action={false}
          name="name"
          autocomplete="name"
          maxlength={80}
          hint="Up to 80 characters"
          invalid={left_name && !open}
          busy={view.creating}
          bind:value={name}
          oninput={() => (left_name = false)}
          onblur={() => (left_name = true)}
          placeholder="Ada Lovelace"
        />
      </div>
      <div>
        <Button
          type="submit"
          tone={open ? "horizon" : "secondary"}
          disabled={!open}
          working={view.creating}
          working_text="Creating your account"
        >
          Create account
        </Button>
        <FeedbackLabel feedback={feedback_of(view.error)} id="callback-feedback" />
      </div>
    </form>
    <Well>
      By creating an account, you agree to our <a href="/terms">Terms of Service</a> and confirm you have read our
      <a href="/privacy">Privacy Policy</a>.
    </Well>
  {:else if Callback.$is("Lost")(view)}
    <Heading
      title="This sign-in can't finish here"
      text="This tab didn't start the sign-in, or it already finished."
      alert
    />
    {@render to_sign_in()}
  {:else if Callback.$is("Failed")(view)}
    <Heading title="Sign-in didn't finish" text={view.message} alert />
    {@render to_sign_in()}
  {/if}
</AuthCard>

<style>
  form {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .avatar {
    flex: none;
    border-radius: var(--kit-radius-field);
    box-shadow: var(--kit-cast-key);
  }
</style>
