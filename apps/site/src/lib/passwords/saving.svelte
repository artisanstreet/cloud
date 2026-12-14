<script lang="ts" effect>
  import { Effect } from "effect"
  import type { Session } from "@artisanstreet/passwords/session"
  import type { Desk } from "./desk.svelte.ts"
  import type { SuggestionSettings, Suggestions } from "./platform.ts"
  import Section from "./ui/section.svelte"
  import Row from "./ui/row.svelte"
  import Button from "./ui/button.svelte"
  import Field from "./ui/field.svelte"

  let { desk, session, service, welcome = false }: {
    desk: Desk
    session: Session
    service: Suggestions
    welcome?: boolean
  } = $props()

  const vaults = $derived(service.private_vaults(session))
  const settings = $derived(yield* service.settings(session.user).pipe(Effect.orElseSucceed(() => null)))
  const change = (current: SuggestionSettings, patch: Partial<SuggestionSettings>) =>
    desk.handle(Effect.gen(function* () {
      yield* service.configure(session.user, { ...current, ...patch })
    }))
  const select = (current: SuggestionSettings, event: Event) => {
    if (!(event.target instanceof HTMLSelectElement)) return Effect.void
    const id = event.target.value
    if (id && !vaults.some((vault) => vault.id === id)) return Effect.void
    return change(current, { vault: id || null })
  }
</script>

{#if settings && !settings.sync_access}
  <Section>
    <Row title="Allow sync" detail="Chrome needs access to api.artisan.st to sync passwords.">
      {#snippet action()}<Button disabled={desk.busy} onclick={yield* desk.handle(service.restore_access)}>Allow</Button>{/snippet}
    </Row>
  </Section>
{/if}
{#if settings && (!welcome || !settings.offered)}
  {@const current = settings}
  <Section title="Saving passwords">
    <Row title="Offer to save passwords" icon="key"
      detail={current.enabled
        ? "When you turn this off, Chrome may ask to keep access to api.artisan.st for sync."
        : "Allow Passwords to check sign-ins on HTTPS websites while unlocked and show a quiet notification."}>
      {#snippet action()}
        {#if welcome}
          <Button tone="quiet" disabled={desk.busy} onclick={yield* change(current, { enabled: false })}>Not now</Button>
        {:else if !current.enabled}
          <Button tone="quiet" disabled={desk.busy} onclick={yield* change(current, { enabled: true, notify: false })}>Toolbar only</Button>
        {/if}
        <Button disabled={desk.busy} onclick={yield* change(current, { enabled: !current.enabled, notify: !current.enabled })}>
          {current.enabled ? "Turn off" : "Turn on"}
        </Button>
      {/snippet}
    </Row>
    {#if current.enabled}
      <Row title="Desktop notifications" detail="You can always review suggestions from the Chrome toolbar.">
        {#snippet action()}
          <Button disabled={desk.busy} onclick={yield* change(current, { notify: !current.notify })}>
            {current.notify ? "Turn off" : "Turn on"}
          </Button>
        {/snippet}
      </Row>
      {#if vaults.length > 1 || !vaults.length || current.vault && !vaults.some((v) => v.id === current.vault)}
        <Row title="Save new logins in" detail={vaults.length ? "Only private vaults are available." : "Create a private vault to save new logins."}>
          {#snippet action()}
            {#if vaults.length}
              <Field label="Vault for new logins" hidden>
                <select aria-label="Vault for new logins" disabled={desk.busy} value={current.vault ?? ""} onchange={yield* select(current, event)}>
                  {#if current.vault && !vaults.some((v) => v.id === current.vault)}
                    <option disabled value={current.vault}>Choose a vault</option>
                  {/if}
                  <option value="">Default</option>
                  {#each vaults as vault (vault.id)}<option value={vault.id}>{vault.name}</option>{/each}
                </select>
              </Field>
            {/if}
          {/snippet}
        </Row>
      {/if}
      <Row title="Getting two prompts?" detail="Turn off offers to save passwords in Google Password Manager.">
        {#snippet action()}
          <Button onclick={yield* desk.handle(service.open_settings)}>Chrome settings</Button>
        {/snippet}
      </Row>
    {/if}
  </Section>
  {#if !welcome && current.excluded.length}
    <Section title="Never save on these websites">
      {#each current.excluded as site (site)}
        <Row title={site} icon="world">
          {#snippet action()}
            <Button disabled={desk.busy} onclick={yield* change(current, { excluded: current.excluded.filter((value) => value !== site) })}>Allow</Button>
          {/snippet}
        </Row>
      {/each}
    </Section>
  {/if}
{/if}
