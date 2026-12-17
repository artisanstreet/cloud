<script lang="ts" effect>
  import { Effect, Option } from "effect";
  import { SecondFactor } from "@artisanstreet/core-client";
  import { page } from "$app/state";
  import { VITE_EDITOR_ORIGIN } from "$app/env/public";
  import { replaceState } from "$app/navigation";
  import { Approval, approve, without_token } from "../../../lib/auth/sign-in/approve.ts";
  import { complete, finish_problem_of, FinishProblem, Flow } from "../../../lib/auth/sign-in/flow.ts";
  import TwoStep from "../../../lib/auth/sign-in/two-step.svelte";
  import { Way } from "../../../lib/auth/sign-in/two-step.ts";
  import { dashboard_url } from "../../../lib/auth/return-to.ts";
  import { debug_scenes } from "../../../lib/auth/debug/scenes.svelte.ts";
  import AuthCard from "../../../lib/auth/shell/auth-card.svelte";
  import Heading from "../../../lib/auth/shell/heading.svelte";
  import Button from "../../../lib/auth/shell/button.svelte";
  import FeedbackLabel from "../../../lib/auth/feedback/feedback.svelte";
  import { Feedback } from "../../../lib/auth/sign-in/view.ts";
  import { Scene } from "../../../lib/auth/sign-in/scenarios.ts";

  const token = Option.fromNullishOr(page.url.searchParams.get("token")).pipe(
    Option.filter((value) => value.length > 0),
  );
  const destination = dashboard_url(
    { site: page.url.origin, editor: VITE_EDITOR_ORIGIN },
    page.url.searchParams.get("return_to"),
  );

  let approval: Approval = $state(Approval.Ready());
  let finish: Flow = $state(Flow.Idle());
  let start: Way = $state.raw(Way.Authenticator());

  let debug_token: boolean | null = $state(null);

  $effect(() => {
    const scene = debug_scenes.current?.scene;
    Option.match(Option.fromNullishOr(scene).pipe(Option.filter(Scene.$is("Approve"))), {
      onNone: () => {
        debug_token = null;
        approval = Approval.Ready();
        finish = Flow.Idle();
        start = Way.Authenticator();
      },
      onSome: (next) => {
        debug_token = next.token;
        approval = next.approval;
        finish = next.finish;
        start = next.way;
      },
    });
  });

  const has_token = $derived(debug_token ?? Option.isSome(token));

  const same_browser = $derived(
    Approval.$is("SameBrowser")(approval) ? Option.some(approval.login) : Option.none(),
  );
  const finishing = $derived(Flow.$is("Finishing")(finish));
  const problem = $derived(finish_problem_of(finish));
  const finish_feedback = $derived(
    Option.match(Option.filter(problem, FinishProblem.$is("Failed")), {
      onNone: () => Feedback.None(),
      onSome: ({ message }) => Feedback.Error({ message }),
    }),
  );

  const scrub_token = Effect.sync(() => replaceState(without_token(page.url), {}));

  const consume = (value: string) =>
    Effect.gen(function* () {
      approval = Approval.Approving();
      const result = yield* approve(value);
      approval = result;
      yield* Approval.$is("Failed")(result) ? Effect.void : scrub_token;
    });

  const Approve = Option.match(token, { onNone: () => Effect.void, onSome: consume });

  const emit = (next: Flow) =>
    Effect.sync(() => {
      finish = next;
      if (Flow.$is("SignedIn")(next)) window.location.assign(next.destination);
    });

  const finish_with = (factor: SecondFactor) =>
    Effect.suspend(() =>
      Option.match(same_browser, {
        onNone: () => Effect.void,
        onSome: (login) => complete(login, factor, destination, emit),
      }),
    );
</script>

<svelte:head>
  <title>Approve sign-in | Artisan Street</title>
</svelte:head>

{#snippet to_sign_in()}
  <Button href="/auth" tone="secondary">Back to sign-in</Button>
{/snippet}

<AuthCard>
  {#if Approval.$is("Ready")(approval) || Approval.$is("Approving")(approval)}
    {#if has_token}
      <Heading
        title="Approve this sign-in?"
        text="This signs in the browser that asked for the link. Only approve it if you just tried to sign in."
      />
      <Button
        type="button"
        working={Approval.$is("Approving")(approval)}
        working_text="Approving"
        onclick={yield* Approve}
      >
        Approve sign-in
      </Button>
    {:else}
      <Heading
        title="This link is incomplete"
        text="It's missing the part that approves the sign-in. Open the full link from your email."
        alert
      />
      {@render to_sign_in()}
    {/if}
  {:else if Approval.$is("Handed")(approval)}
    <Heading title="Approved" text="The tab that asked for this link is signing you in. You can close this one." />
  {:else if Approval.$is("SameBrowser")(approval)}
    {#if approval.login.phone || approval.login.totp_required}
      {@const first = approval.login.phone ? Way.Phone() : start}
      {#key first._tag}
        <TwoStep request={approval.login.request_id} start={first} busy={finishing} {problem} submit={finish_with} />
      {/key}
    {:else}
      <Heading title="Approved" text="The tab that asked for this link is closed, so finish signing in here." />
      <div>
        <Button
          type="button"
          working={finishing}
          working_text="Signing you in"
          onclick={yield* finish_with(SecondFactor.None())}
        >
          Continue here
        </Button>
        <FeedbackLabel feedback={finish_feedback} id="approve-feedback" />
      </div>
    {/if}
  {:else if Approval.$is("OtherDevice")(approval)}
    <Heading title="Approved" text="Go back to the device you started on. It finishes signing in on its own." />
  {:else if Approval.$is("Expired")(approval)}
    <Heading title="This link has expired" text="Sign-in links only work for a few minutes." alert />
    {@render to_sign_in()}
  {:else if Approval.$is("Failed")(approval)}
    <Heading title="Couldn't approve this sign-in" text={approval.message} alert />
    {@render to_sign_in()}
  {/if}
</AuthCard>
