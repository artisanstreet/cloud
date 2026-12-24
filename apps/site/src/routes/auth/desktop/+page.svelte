<script lang="ts" effect>
  import { Effect } from "effect";
  import { page } from "$app/state";
  import {
    DesktopRequest,
    DesktopView,
    desktop_request_of,
    incomplete_message,
    start_desktop,
  } from "../../../lib/auth/desktop/handoff.ts";
  import { provider_names } from "../../../lib/auth/sign-in/oauth.ts";
  import AuthCard from "../../../lib/auth/shell/auth-card.svelte";
  import Button from "../../../lib/auth/shell/button.svelte";
  import Heading from "../../../lib/auth/shell/heading.svelte";

  const request = desktop_request_of(page.url);
  const destination = `${page.url.origin}/auth/desktop/grant`;

  const shown = DesktopRequest.$match(request, {
    Valid: ({ provider }) => DesktopView.Connecting({ provider }),
    Invalid: () => DesktopView.Incomplete(),
  });

  const begin = DesktopRequest.$match(request, {
    Valid: ({ provider, handoff }) => start_desktop(provider, handoff, destination).pipe(Effect.as(shown)),
    Invalid: () => Effect.succeed(shown),
  });

  let view: DesktopView = $state(shown);
  view = yield* begin;
</script>

<svelte:head>
  <title>Sign in to Artisan Editor | Artisan Street</title>
</svelte:head>

<AuthCard>
  {#if DesktopView.$is("Connecting")(view)}
    <Heading
      title="Sign in to Artisan Editor"
      text="You'll sign in with {provider_names[view.provider]}, then head back to the app."
    />
    <Button type="button" working working_text="Connecting to {provider_names[view.provider]}">Connect</Button>
  {:else}
    <Heading title="Couldn't sign in to Artisan Editor" text={incomplete_message} alert />
  {/if}
</AuthCard>
