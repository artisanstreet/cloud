<script lang="ts" effect>
  import { Effect, Option } from "effect";
  import { DesktopView, grant_desktop, incomplete_message, recall_handoff } from "../../../../lib/auth/desktop/handoff.ts";
  import AuthCard from "../../../../lib/auth/shell/auth-card.svelte";
  import Button from "../../../../lib/auth/shell/button.svelte";
  import Heading from "../../../../lib/auth/shell/heading.svelte";

  const grant = Effect.gen(function* () {
    const pending = yield* recall_handoff;
    return yield* Option.match(pending, {
      onNone: () => Effect.succeed(DesktopView.Incomplete()),
      onSome: (handoff) => grant_desktop(handoff).pipe(Effect.as(DesktopView.Granting())),
    });
  });

  let view: DesktopView = $state(DesktopView.Granting());
  view = yield* grant;
</script>

<svelte:head>
  <title>Signing in | Artisan Street</title>
</svelte:head>

<AuthCard>
  {#if DesktopView.$is("Incomplete")(view)}
    <Heading title="Couldn't sign in to Artisan Editor" text={incomplete_message} alert />
  {:else}
    <Heading title="Sign in to Artisan Editor" text="We're handing your sign-in back to the app." />
    <Button type="button" working working_text="Signing you in">Sign in</Button>
  {/if}
</AuthCard>
