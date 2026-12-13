<script lang="ts" effect>
  import { Effect } from "effect"
  import { denied, type Entry } from "@artisanstreet/passwords"
  import type { Local } from "@artisanstreet/passwords/session"
  import { transfer, type Mode } from "@artisanstreet/passwords/transfer"
  import type { Desk } from "./desk.svelte.ts"
  import { Page } from "./navigation.ts"
  import Section from "./ui/section.svelte"
  import Field from "./ui/field.svelte"
  import Button from "./ui/button.svelte"

  let {desk, entry, source, targets, close}: {desk:Desk; entry:Entry; source:Local; targets:readonly Local[]; close:()=>void} = $props()
  let selected = $state("")
  let password = $state("")
  const target = $derived(targets.find(local => local.packet.access.vault === selected))
  const shared = $derived(!!target && target.packet.access.members.length > 1)
  const biometric = $derived(desk.enrolled && !!desk.platform.biometric)
  const phone = $derived(entry.fields.content._tag === "Login" && !!entry.fields.content.authenticator)
  const grants = $derived(source.vault.grants.some(grant => grant.expires > desk.now && grant.entries.some(item => item.id === entry.id)))
  const label = (item:Local) => {
    const count = item.packet.access.members.length
    const name = item.vault.name
    const duplicate = targets.some(local => local !== item && local.vault.name === name)
    return name + (duplicate ? " · " + item.packet.access.vault.slice(0,8) : "") + (count === 1 ? " · Only you" : " · " + count + " members")
  }
  const submit = (mode:Mode) => desk.handle(Effect.gen(function* () {
    const page = desk.page
    const current = desk.current
    const from = source
    const destination = target
    const item = entry.id
    if (!current || !destination) return yield* denied("Choose another vault.")
    if (shared) {
      const secret = password
      password = ""
      yield* desk.confirm(secret,biometric)
    }
    if (current !== desk.current || from !== desk.vault || destination !== target || entry.id !== item)
      return yield* denied("Review the item and destination again.")
    const id = destination.packet.access.vault
    const result = yield* transfer(current,desk.platform.api,from.packet.access.vault,item,id,mode,Date.now()).pipe(
      Effect.tap(next => current === desk.current ? desk.persist(next.session) : Effect.void),
      Effect.uninterruptible
    )
    if (desk.current !== result.session || desk.page !== page) return
    close()
    desk.selected.id = id
    desk.query = ""
    desk.category = desk.platform.popup ? "This website" : "All items"
    desk.go(Page.Item({id:result.entry}))
    desk.notify((mode === "move" ? "Moved to " : "Copied to ") + destination.vault.name)
  }))
</script>

<Section title="Move or copy">
  <div class="form">
    {#if phone}
      <p class="note">The verification key on your phone is bound to this login. Remove phone verification before moving or copying it.</p>
    {:else}
      <Field label="Destination vault">
        <select bind:value={selected} disabled={desk.busy} onchange={() => password=""}>
          <option value="">Choose a vault</option>
          {#each targets as local (local.packet.access.vault)}
            <option value={local.packet.access.vault}>{label(local)}</option>
          {/each}
        </select>
      </Field>
      <p class="note">Only the current version and its attachments are transferred. Moving puts the original and its history in Trash in {source.vault.name}.</p>
      {#if grants}<p class="note">Moving this variable pauses project grants that use it. Copying leaves them active.</p>{/if}
      {#if shared && target}
        <p class="note">Everyone in {target.vault.name} can read this item. Confirm {biometric ? "on your device" : "with your passphrase"} to share it.</p>
        {#if !biometric}
          <Field label="Passphrase"><input type="password" autocomplete="current-password" bind:value={password} disabled={desk.busy} /></Field>
        {/if}
      {/if}
    {/if}
    <div class="actions">
      <Button disabled={desk.busy} onclick={close}>Cancel</Button>
      {#if !phone}
        <Button disabled={desk.busy || !target || (shared && !biometric && !password)} onclick={yield* submit("copy")}>Copy</Button>
        <Button disabled={desk.busy || !target || (shared && !biometric && !password)} tone="horizon" onclick={yield* submit("move")}>Move</Button>
      {/if}
    </div>
  </div>
</Section>
