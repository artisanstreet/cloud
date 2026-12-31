<script lang="ts" effect>
  import { Effect } from "effect";
  import { page } from "$app/state";
  import { connect, ConnectView, prepare, sign_in_url } from "../../../lib/auth/connect/request.ts";
  import { Feedback } from "../../../lib/auth/sign-in/view.ts";
  import FeedbackLabel from "../../../lib/auth/feedback/feedback.svelte";
  import AuthCard from "../../../lib/auth/shell/auth-card.svelte";
  import Button from "../../../lib/auth/shell/button.svelte";
  import Heading from "../../../lib/auth/shell/heading.svelte";
  import Well from "../../../lib/auth/shell/well.svelte";

  let view: ConnectView = $state(ConnectView.Checking());

  const go = (url: string) => Effect.sync(() => window.location.replace(url));

  const show = (next: ConnectView) =>
    Effect.gen(function* () {
      view = next;
      if (ConnectView.$is("SignIn")(next)) yield* go(sign_in_url);
      if (ConnectView.$is("Leaving")(next)) yield* go(next.url);
    });

  const Connect = Effect.gen(function* () {
    if (!ConnectView.$is("Confirm")(view)) return;
    const { asked } = view;
    view = ConnectView.Connecting({ asked });
    yield* show(yield* connect(asked));
  });

  const Decline = Effect.gen(function* () {
    if (!ConnectView.$is("Confirm")(view)) return;
    yield* show(ConnectView.Leaving({ url: view.asked.decline_url }));
  });

  yield* show(yield* prepare(page.url));
</script>

<svelte:head>
  <title>Connect an app | Artisan</title>
  <meta name="referrer" content="no-referrer" />
</svelte:head>

<AuthCard>
  {#if ConnectView.$is("Incomplete")(view)}
    <Heading title="This link is incomplete" text="Start again from the app you want to connect." />
  {:else if ConnectView.$is("Checking")(view) || ConnectView.$is("SignIn")(view)}
    <Heading title="Connect to Artisan Editor" text="Checking who's signed in here." />
  {:else if ConnectView.$is("Leaving")(view)}
    <Heading title="Connect to Artisan Editor" text="Taking you back to the app." />
  {:else if ConnectView.$is("Confirm")(view) || ConnectView.$is("Connecting")(view)}
    {@const { asked } = view}
    {@const connecting = ConnectView.$is("Connecting")(view)}
    <Heading
      title="Connect {asked.name}?"
      text="It can read your threads and start work on every computer signed in as {asked.email}. That work can change files and run commands."
    />
    <Button type="button" disabled={connecting} onclick={yield* Connect}>
      {connecting ? "Connecting…" : "Connect"}
    </Button>
    <Button type="button" tone="secondary" disabled={connecting} onclick={yield* Decline}>Cancel</Button>
    <Well>You'll return to {asked.destination}. Disconnect it anytime from your account page.</Well>
  {:else}
    <Heading title="Couldn't connect this app" />
    <FeedbackLabel feedback={Feedback.Error({ message: view.message })} id="connect-feedback" />
  {/if}
</AuthCard>
