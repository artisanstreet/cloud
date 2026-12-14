<script lang="ts" effect>
  import { Effect } from "effect"
  import { authorization_path, type Authorization } from "@artisanstreet/passwords/api"
  import type { Desk } from "./desk.svelte.ts"
  import Prompt from "./ui/prompt.svelte"
  import Button from "./ui/button.svelte"
  import Row from "./ui/row.svelte"
  import Section from "./ui/section.svelte"

  let { desk, request }: { desk:Desk; request:Authorization } = $props()
  let approved = $state(false)
  const account = $derived(desk.account)
  const allow = Effect.gen(function* () {
    yield* desk.platform.api.authorize(request)
    approved = true
  })
  const close = () => {
    desk.authorization = null
    desk.platform.clear_authorization?.()
  }
</script>

<Prompt title="Sync with Artisan Passwords">
  <Section>
    {#if approved}
      <Row title="Approved" icon="shield-lock" detail={"Go back to " + request.label + " to finish turning on sync."} />
    {:else}
      <Row title={request.label} detail="Only approve a request you started on your own device." icon="device-laptop" />
      <div class="form">
        <p class="note">Check that the code in Passwords matches this one.</p>
        <code>{request.id.slice(0,12)}</code>
        {#if account}
          <p class="note">Allow this device to sync encrypted vaults with {account.email}.</p>
        {:else if !desk.busy}
          <a href={"/auth?return_to=" + encodeURIComponent(authorization_path(request))}>Sign in to Artisan Street</a>
        {/if}
        {#if desk.error}<p role="alert" class="note error">{desk.error}</p>{/if}
      </div>
    {/if}
  </Section>
  <div class="actions">
    <Button tone={approved ? "horizon" : "quiet"} disabled={desk.busy} onclick={close}>{approved ? "Done" : "Cancel"}</Button>
    {#if !approved && account}
      <Button tone="horizon" disabled={desk.busy} onclick={yield* desk.handle(allow)}>Approve</Button>
    {/if}
  </div>
</Prompt>
