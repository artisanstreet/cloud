<script lang="ts" effect>
  import { Effect } from "effect"
  import type { Session } from "@artisanstreet/passwords/session"
  import type { Desk } from "./desk.svelte.ts"
  import type { Suggestions } from "./platform.ts"
  import Section from "./ui/section.svelte"
  import Row from "./ui/row.svelte"
  import Button from "./ui/button.svelte"

  let { desk, session, service }: { desk: Desk; session: Session; service: Suggestions } = $props()
  const offer = $derived(yield* service.review(session))
  const decide = (id: string, action: "save" | "never" | "dismiss") =>
    desk.handle(Effect.gen(function* () {
      const message = yield* service.decide(id, action)
      desk.notify(message)
    }))
</script>

{#if offer && offer.origin === desk.website && offer.expires > desk.now}
  {@const current = offer}
  <Section title={current.shared ? "Update shared password?" : current.update ? "Update password?" : "Save password?"}>
    <Row icon="key" title={new URL(current.origin).host} detail={current.username + " · " + current.vault}>
      {#snippet action()}
        <Button tone="quiet" icon="x" aria-label="Not now" title="Not now" disabled={desk.busy} onclick={yield* decide(current.id, "dismiss")} />
      {/snippet}
    </Row>
    <div class="form">
      {#if current.shared}<p class="note">Everyone with access to this vault will see the new password.</p>{/if}
      <div class="actions">
        <Button tone="quiet" disabled={desk.busy} onclick={yield* decide(current.id, "never")}>Never for this site</Button>
        <Button tone="horizon" disabled={desk.busy} onclick={yield* decide(current.id, "save")}>{current.update ? "Update" : "Save"}</Button>
      </div>
    </div>
  </Section>
{/if}
