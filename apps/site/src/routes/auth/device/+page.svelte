<script lang="ts" effect>
  import { Effect, Option } from "effect";
  import { page } from "$app/state";
  import { approve, prepare, remote_request_of, RemoteView, sign_in_url } from "../../../lib/auth/remote/approval.ts";
  import { Feedback } from "../../../lib/auth/sign-in/view.ts";
  import FeedbackLabel from "../../../lib/auth/feedback/feedback.svelte";
  import AuthCard from "../../../lib/auth/shell/auth-card.svelte";
  import Button from "../../../lib/auth/shell/button.svelte";
  import Heading from "../../../lib/auth/shell/heading.svelte";
  import Well from "../../../lib/auth/shell/well.svelte";

  const request = remote_request_of(page.url);
  const device = Option.match(request, {
    onNone: () => "another device",
    onSome: ({ name }) => Option.getOrElse(name, () => "another device"),
  });
  const again = sign_in_url(page.url.pathname + page.url.search);

  let view: RemoteView = $state(Option.isSome(request) ? RemoteView.Checking() : RemoteView.Incomplete());

  const leave_to_sign_in = Effect.sync(() => window.location.replace(again));

  const Prepare = Option.match(request, {
    onNone: () => Effect.succeed(RemoteView.Incomplete()),
    onSome: prepare,
  });

  const Approve = Effect.suspend(() =>
    Option.match(request, {
      onNone: () => Effect.void,
      onSome: (pending) =>
        Effect.gen(function* () {
          if (!RemoteView.$is("Confirm")(view)) return;
          view = RemoteView.Approving({ email: view.email, code: view.code });
          view = yield* approve(pending);
        }),
    }),
  );

  view = yield* Prepare.pipe(
    Effect.tap((next) => (RemoteView.$is("SignIn")(next) ? leave_to_sign_in : Effect.void)),
  );
</script>

<svelte:head>
  <title>Approve sign-in | Artisan</title>
  <meta name="referrer" content="no-referrer" />
</svelte:head>

<AuthCard>
  {#if RemoteView.$is("Incomplete")(view)}
    <Heading title="This link is incomplete" text="Copy the whole link from the device you're signing in on." />
  {:else if RemoteView.$is("Checking")(view) || RemoteView.$is("SignIn")(view)}
    <Heading title="Sign in on {device}" text="Checking who's signed in here." />
  {:else if RemoteView.$is("Confirm")(view) || RemoteView.$is("Approving")(view)}
    <Heading
      title="Sign in on {device}?"
      text="This signs that device in as {view.email}. Only approve it if you just started signing in there and it shows this code."
    />
    <output class="code" aria-label="Confirmation code">{view.code}</output>
    <Button type="button" disabled={RemoteView.$is("Approving")(view)} onclick={yield* Approve}>
      {RemoteView.$is("Approving")(view) ? "Approving…" : "Approve sign-in"}
    </Button>
    <Well>Not you, or a different code? Close this page and nothing happens.</Well>
  {:else if RemoteView.$is("Approved")(view)}
    <Heading title="Approved" text="Go back to {device}. It finishes signing in on its own." />
  {:else}
    <Heading title="Couldn't approve this sign-in" />
    <FeedbackLabel feedback={Feedback.Error({ message: view.message })} id="remote-feedback" />
  {/if}
</AuthCard>

<style>
  .code {
    display: block;
    padding: 16px;
    border-radius: var(--kit-radius-field);
    background: var(--kit-well);
    box-shadow: var(--kit-sunken);
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 1.5rem;
    letter-spacing: 0.12em;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
</style>
