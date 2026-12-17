<script lang="ts" effect>
  import { Effect, Option } from "effect";
  import { page } from "$app/state";
  import { VITE_EDITOR_ORIGIN } from "$app/env/public";
  import { return_url } from "../../../lib/auth/return-to.ts";
  import { friendly_error } from "../../../lib/auth/sign-in/messages.ts";
  import { account_of, link_provider, LinkView, provider_names, provider_of } from "../../../lib/auth/sign-in/oauth.ts";
  import { Feedback } from "../../../lib/auth/sign-in/view.ts";
  import FeedbackLabel from "../../../lib/auth/feedback/feedback.svelte";
  import AuthCard from "../../../lib/auth/shell/auth-card.svelte";
  import Heading from "../../../lib/auth/shell/heading.svelte";
  import Well from "../../../lib/auth/shell/well.svelte";

  const destination = return_url(
    { site: page.url.origin, editor: VITE_EDITOR_ORIGIN },
    page.url.searchParams.get("return_to"),
  );

  const requested = provider_of(page.url);
  const again = `/auth?${new URLSearchParams({ return_to: page.url.pathname + page.url.search })}`;
  const unsupported = LinkView.Failed({ message: "That sign-in method isn't one we support." });

  const link = page.url.searchParams.has("linked") || page.url.searchParams.has("link_problem")
    ? Effect.succeed(LinkView.Returned())
    : Option.match(requested, {
    onNone: () => Effect.succeed(unsupported),
    onSome: (provider) =>
      link_provider(provider, account_of(page.url), destination).pipe(
        Effect.as(LinkView.Working({ provider })),
        Effect.catchTag("FlowLost", () =>
          Effect.succeed(LinkView.Failed({ message: "This browser wouldn't let us remember the request. Try again." })),
        ),
        Effect.catch((failure) => Effect.succeed(
          failure._tag === "ApiFailure" && failure.status === 401
            ? LinkView.SignIn()
            : LinkView.Failed({ message: friendly_error(failure) }),
        )),
      ),
  });

  let view: LinkView = $state(
    Option.match(requested, { onNone: () => unsupported, onSome: (provider) => LinkView.Working({ provider }) }),
  );
  view = yield* link;
</script>

<svelte:head>
  <title>Connect account | Artisan Street</title>
</svelte:head>

<AuthCard>
  {#if LinkView.$is("Working")(view)}
    <Heading
      title="Connecting to {provider_names[view.provider]}"
      text="You'll approve it on {provider_names[view.provider]}, then return to the Editor."
      working
    />
  {:else if LinkView.$is("SignIn")(view)}
    <Heading title="Sign in to connect your account" text="Use the same Artisan account you use in the Editor." />
    <Well><a href={again}>Sign in</a></Well>
  {:else if LinkView.$is("Returned")(view)}
    <Heading
      title={page.url.searchParams.has("link_problem") ? "That sign-in belongs to another account" : "Return to the Editor"}
      text="Refresh sign-in methods in Account to see your connections."
    />
  {:else}
    <Heading title="Couldn't connect that account" />
    <FeedbackLabel feedback={Feedback.Error({ message: view.message })} id="link-feedback" />
    <Well><a href="/">Back to Artisan Street</a></Well>
  {/if}
</AuthCard>
