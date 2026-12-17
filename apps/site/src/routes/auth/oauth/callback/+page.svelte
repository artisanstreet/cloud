<script lang="ts" effect>
  import { Effect, Option } from "effect";
  import { type SecondFactor } from "@artisanstreet/core-client"
  import Phone from "../../../../lib/auth/sign-in/phone.svelte"
  import { page } from "$app/state";
  import type { CoreFailure } from "@artisanstreet/core-client";
  import { friendly_error } from "../../../../lib/auth/sign-in/messages.ts";
  import { second_factor } from "../../../../lib/auth/sign-in/state.ts";
  import { FactorKind, Feedback, rejected_message } from "../../../../lib/auth/sign-in/view.ts";
  import {
    Callback,
    exchange,
    finish_second_factor,
    finish_signup,
    FlowLost,
    Landing,
    leave_for,
    OauthProblem,
    provider_return_of,
    ProviderReturn,
    recall,
    type PendingFlow,
    type Profile,
  } from "../../../../lib/auth/sign-in/oauth.ts";
  import { Back, back_of, leave_for_editor, recall_handoff, Setback } from "../../../../lib/auth/desktop/handoff.ts";
  import FeedbackLabel from "../../../../lib/auth/feedback/feedback.svelte";
  import AuthCard from "../../../../lib/auth/shell/auth-card.svelte";
  import Field from "../../../../lib/auth/shell/field.svelte";
  import Heading from "../../../../lib/auth/shell/heading.svelte";
  import Well from "../../../../lib/auth/shell/well.svelte";

  let code = $state("");
  let phone = $state(false);
  let use_recovery = $state(false);
  let name = $state("");

  const kind = $derived(use_recovery ? FactorKind.Recovery() : FactorKind.Authenticator());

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
      SecondFactor: (challenge) => Effect.sync(()=>{
        phone=!!challenge.phone
        return Callback.SecondFactor({pending,error:Option.none(),verifying:false})
      }),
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

  const code_problem = (failure: CoreFailure) =>
    failure._tag === "ApiFailure" && failure.status === 403 ? rejected_message(kind) : friendly_error(failure);

  const verify = (pending: PendingFlow,factor=second_factor(use_recovery,code)) =>
    Effect.gen(function* () {
      view = Callback.SecondFactor({ pending, error: Option.none(), verifying: true });
      yield* finish_second_factor(pending, factor);
    }).pipe(
      Effect.catch((failure) =>
        Effect.sync(() => {
          view = Callback.SecondFactor({ pending, error: Option.some(code_problem(failure)), verifying: false });
        }),
      ),
    );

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

  const finish_phone=(factor:SecondFactor)=>Effect.suspend(()=>
    Callback.$is("SecondFactor")(view) && !view.verifying?verify(view.pending,factor):Effect.void
  )

  const submit_code = Effect.suspend(() =>
    Callback.$is("SecondFactor")(view) && !view.verifying ? verify(view.pending) : Effect.void,
  );

  const submit_signup = Effect.suspend(() =>
    Callback.$is("Signup")(view) && !view.creating ? create(view.pending, view.profile) : Effect.void,
  );

  const feedback_of = (error: Option.Option<string>) =>
    Option.match(error, { onNone: () => Feedback.None(), onSome: (message) => Feedback.Error({ message }) });

  const toggle_recovery = () => {
    code = "";
    use_recovery = !use_recovery;
  };
</script>

<svelte:head>
  <title>Signing in | Artisan Street</title>
</svelte:head>

<AuthCard>
  {#if Callback.$is("Working")(view)}
    <Heading title="Signing you in" text="Finishing up with your provider." working />
  {:else if Callback.$is("SecondFactor")(view) && phone}
    <Phone id={view.pending.flow_id} secret={view.pending.flow_secret} submit={finish_phone} busy={view.verifying} problem={Option.isSome(view.error)} />
  {:else if Callback.$is("SecondFactor")(view)}
    <Heading
      title="Two-step verification"
      text={use_recovery
        ? "Enter one of your saved recovery codes."
        : "Enter the 6-digit code from your authenticator app."}
    />
    <form class="fields" method="dialog" novalidate onsubmit={yield* submit_code}>
      <Field
        id="callback-code"
        label={use_recovery ? "Recovery code" : "Authenticator code"}
        inputmode={use_recovery ? "text" : "numeric"}
        autocomplete={use_recovery ? "off" : "one-time-code"}
        placeholder={use_recovery ? "xxxx-xxxx-xxxx" : "123456"}
        aria-describedby="callback-feedback"
        invalid={Option.isSome(view.error)}
        busy={view.verifying}
        bind:value={code}
      />
      <FeedbackLabel feedback={feedback_of(view.error)} id="callback-feedback" />
    </form>
    <Well>
      {use_recovery ? "Have your authenticator?" : "Lost your authenticator?"}
      <button type="button" onclick={toggle_recovery}>
        {use_recovery ? "Use a code from it" : "Use a recovery code"}
      </button>
      instead.
    </Well>
  {:else if Callback.$is("Signup")(view)}
    {@const avatar = view.profile.avatar_url}
    {@const email = view.profile.email}
    <Heading title="Create your account">
      {#snippet text()}
        We're going to create a new account using the email address <span class="email">{email}</span>. What should we call you?
      {/snippet}
      {#snippet leading()}
        {#if avatar !== null}
          <img class="avatar" src={avatar} alt="" width="44" height="44" />
        {/if}
      {/snippet}
    </Heading>
    <form class="fields" method="dialog" novalidate onsubmit={yield* submit_signup}>
      <Field
        id="callback-name"
        label="Name"
        autocomplete="name"
        maxlength={120}
        placeholder="Your name"
        aria-describedby="callback-feedback"
        invalid={Option.isSome(view.error)}
        busy={view.creating}
        bind:value={name}
      />
      <FeedbackLabel feedback={feedback_of(view.error)} id="callback-feedback" />
    </form>
  {:else if Callback.$is("Lost")(view)}
    <Heading
      title="This sign-in can't finish here"
      text="This tab didn't start the sign-in, or it already finished."
    />
    <Well><a href="/auth">Start again</a> from the sign-in page.</Well>
  {:else if Callback.$is("Failed")(view)}
    <Heading title="Sign-in didn't finish" />
    <FeedbackLabel feedback={Feedback.Error({ message: view.message })} id="callback-feedback" />
    <Well><a href="/auth">Back to sign-in</a></Well>
  {/if}
</AuthCard>

<style>
  .fields {
    display: flex;
    flex-direction: column;
  }

  .avatar {
    flex: none;
    border-radius: var(--kit-radius-field);
    box-shadow: var(--kit-cast-key);
  }

  .email {
    color: var(--kit-ink);
  }
</style>
