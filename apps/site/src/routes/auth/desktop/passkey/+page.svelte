<script lang="ts" effect>
  import { Data, Effect, Option } from "effect";
  import { page } from "$app/state";
  import { Answer, answer_url, perform, Request, request_of } from "../../../../lib/auth/desktop/passkey.ts";
  import AuthCard from "../../../../lib/auth/shell/auth-card.svelte";
  import Button from "../../../../lib/auth/shell/button.svelte";
  import Heading from "../../../../lib/auth/shell/heading.svelte";
  import Well from "../../../../lib/auth/shell/well.svelte";

  type Stage = Data.TaggedEnum<{
    Ready: {};
    Asking: {};
    Failed: {};
    Returning: {};
    Closed: {};
  }>;
  const Stage = Data.taggedEnum<Stage>();
  class ReturnFailed extends Data.TaggedError("ReturnFailed")<{ readonly cause: unknown }> {}

  const task = yield* Effect.sync(() => {
    const active = request_of(window.location.hash);
    if (window.location.hash) history.replaceState(history.state, "", window.location.pathname + window.location.search);
    return active;
  });
  let stage = $state.raw<Stage>(Stage.Ready());
  const busy = $derived(Stage.$is("Asking")(stage) || Stage.$is("Returning")(stage));

  const finish = (request: Request, response: Answer) =>
    Effect.gen(function* () {
      stage = Stage.Returning();
      const target = yield* answer_url(request.port, response);
      yield* Effect.try({
        try: () => window.location.replace(target),
        catch: (cause) => new ReturnFailed({ cause }),
      });
    }).pipe(Effect.catch(() => Effect.sync(() => {
      stage = Stage.Closed();
    })));

  const submit = (request: Request) =>
    Effect.gen(function* () {
      if (busy) return;
      stage = Stage.Asking();
      yield* perform(request).pipe(
        Effect.matchEffect({
          onSuccess: (answer) => finish(request, answer),
          onFailure: () => Effect.sync(() => {
            stage = Stage.Failed();
          }),
        }),
      );
    });
</script>

<svelte:head>
  <title>Passkeys | Artisan Editor</title>
  <meta name="referrer" content="no-referrer" />
</svelte:head>

<AuthCard>
  {#if page.url.searchParams.has("done") && Option.isNone(task)}
    <Heading title="Return to Artisan Editor" text="Close this tab and continue in the app." />
  {:else if Option.isNone(task) || Stage.$is("Closed")(stage)}
    <Heading title="Start again in Artisan Editor" text="This passkey request is incomplete or has expired. Close this tab and try again from the app." alert />
  {:else}
    {@const request = task.value}
    {@const adding = Request.guards.Create(request)}
    <Heading
      title={adding ? "Add a passkey to Artisan" : "Sign in to Artisan Editor"}
      text={Request.guards.Create(request)
        ? "Create a passkey for " + request.user.name + " on this device or in your password manager."
        : "Use a passkey to sign in to the app on this computer."}
    />
    <Button
      type="button"
      working={busy}
      working_text={Stage.$is("Returning")(stage) ? "Returning to the app" : "Waiting for your passkey"}
      onclick={yield* submit(request)}
    >{adding ? "Create a passkey" : "Sign in with a passkey"}</Button>
    <Button
      type="button"
      tone="secondary"
      disabled={busy}
      onclick={yield* finish(request, Answer.cases.Dismissed.make({ state: request.state }))}
    >Cancel</Button>
    {#if Stage.$is("Failed")(stage)}
      <p role="alert">Your device didn’t finish that request. Try again or choose another passkey.</p>
    {/if}
    <Well>Only continue if you started this request in Artisan Editor on this computer.</Well>
  {/if}
</AuthCard>

<style>
  p {
    font: var(--kit-caption);
    color: var(--kit-ink);
    margin: 0;
  }
</style>
