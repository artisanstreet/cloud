<script lang="ts" effect>
  import { Effect } from "effect"
  import type { Connection } from "@artisanstreet/passwords/api"
  import type { Session } from "@artisanstreet/passwords/session"
  import type { Device } from "@artisanstreet/passwords/editor/model"
  import { engines } from "@artisanstreet/passwords/editor/protocol"
  import { change_access, entry, revoke_recovery } from "@artisanstreet/passwords/editor/vault"
  import type { Desk } from "../desk.svelte.ts"
  import { Page } from "../navigation.ts"
  import Button from "../ui/button.svelte"
  import Section from "../ui/section.svelte"
  import Row from "../ui/row.svelte"
  import Credential from "./credential.svelte"

  let { desk, session, connection }: { desk: Desk; session: Session; connection: Connection } = $props()
  const vault = $derived(desk.editor)
  const names = { codex: "Codex", claude: "Claude", opencode: "OpenCode", antigravity: "Antigravity" }
  const actions = { save: "Credential saved", grant: "Access updated", remove: "Credential removed" }
  let confirming = $state<string | null>(null)
  let expanded = $state(false)
  const toggle = (device: Device) => desk.handle(Effect.gen(function* () {
    if (!vault) return
    const request = yield* change_access(session.user, vault, device)
    yield* desk.platform.api.editor_access(connection, request)
    confirming = null
    yield* desk.refresh_editor
    desk.notify(device.enabled ? "Computer blocked" : "Computer allowed")
  }))
  const withdraw = Effect.gen(function* () {
    if (!vault || confirming !== vault.recovery?.id) return
    const request = yield* revoke_recovery(session.user, vault)
    yield* desk.platform.api.editor_access(connection, request)
    confirming = null
    yield* desk.refresh_editor
    desk.notify("Recovery key revoked")
  })
  const author = (id: string) => id === session.user.profile.id ? "Passwords" : vault?.devices.find(d => d.profile.id === id)?.label || "Former computer"
</script>

<Section title="Engine credentials">
  {#snippet actions()}
    <Button icon="chevron-left" onclick={() => desk.go(Page.Section({name:"Vaults"}))}>All vaults</Button>
  {/snippet}
  {#if vault}
    {#each engines as engine (engine)}
      {@const packet = entry(vault, engine)}
      {#key packet?.signature}
        <Credential {desk} {session} {connection} {vault} {engine} name={names[engine]} />
      {/key}
    {/each}
  {:else if desk.editor_error}
    <Row title="Can’t open Artisan Editor" detail={desk.editor_error}>
      {#snippet action()}<Button disabled={desk.busy} onclick={yield* desk.handle(desk.refresh_editor)}>Retry</Button>{/snippet}
    </Row>
  {:else}
    <Row title="Syncing…" />
  {/if}
</Section>
{#if vault}
  <Section title="Computers">
    {#each vault.devices as device (device.machine_id)}
      {@const label = device.label || device.machine_id}
      {@const target = device.profile.id + "/" + device.revision}
      <Row icon="device-laptop" title={label} detail={device.enabled ? "Allowed" : "Blocked"}>
        {#snippet action()}
          <Button disabled={desk.busy} onclick={() => confirming = target}>{device.enabled ? "Block" : "Allow"}</Button>
        {/snippet}
      </Row>
      {#if confirming === target}
        <div class="form">
          <p class="note">{device.enabled ? label + " will stop receiving credentials. Rotate keys at the provider to invalidate existing copies." : label + " will receive the credentials in this vault."}</p>
          <div class="actions">
            <Button onclick={() => confirming = null}>Cancel</Button>
            <Button tone={device.enabled ? "danger" : "horizon"} disabled={desk.busy} onclick={yield* toggle(device)}>{device.enabled ? "Block computer" : "Allow computer"}</Button>
          </div>
        </div>
      {/if}
    {:else}
      <Row title="No computers yet" icon="device-laptop" detail="Add a computer in Artisan Editor to use your saved credentials." />
    {/each}
  </Section>
  {#if vault.recovery}
    {@const recovery = vault.recovery.id}
    <Section title="Recovery">
      <Row icon="key" title="Offline recovery key" detail="Restores engine credentials if you lose your computers.">
        {#snippet action()}
          <Button disabled={desk.busy} onclick={() => confirming = recovery}>Revoke</Button>
        {/snippet}
      </Row>
      {#if confirming === recovery}
        <div class="form">
          <p class="note">Revoke the offline key and encrypt the saved credentials again? Keep access through Passwords or an allowed computer.</p>
          <div class="actions">
            <Button onclick={() => confirming = null}>Cancel</Button>
            <Button tone="danger" disabled={desk.busy} onclick={yield* desk.handle(withdraw)}>Revoke recovery key</Button>
          </div>
        </div>
      {/if}
    </Section>
  {/if}
  {#if vault.history.length}
    <Section title="Recent changes">
      {#each vault.history.slice(0, expanded ? 30 : 4) as event (event.engine + event.revision)}
        <Row title={names[event.engine] + " · " + actions[event.action]} detail={author(event.author) + " · " + new Date(event.created_at).toLocaleString()} />
      {/each}
      {#if vault.history.length > 4}
        <Row title={expanded ? "Show less" : "Show more"} onclick={() => expanded = !expanded} />
      {/if}
    </Section>
  {/if}
{/if}
