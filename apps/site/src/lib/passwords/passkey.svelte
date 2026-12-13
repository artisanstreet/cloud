<script lang="ts" effect>
  import { Effect } from "effect"
  import { untrack } from "svelte"
  import { Change, member_role, invalid } from "@artisanstreet/passwords"
  import { type Ceremony, register, matches, authenticate } from "@artisanstreet/passwords/passkey"
  import type { Desk } from "./desk.svelte.ts"
  import type { Passkeys } from "./platform.ts"
  import Outline from "../landing/outline.svelte"
  import Field from "./ui/field.svelte"
  import Section from "./ui/section.svelte"
  import Button from "./ui/button.svelte"

  let { desk, transaction, service }: { desk:Desk; transaction:{id:number;request:Ceremony};service:Passkeys } = $props()
  const request = $derived(transaction.request)
  let password = $state("")
  const choices = $derived.by(() => {
    const operation = request
    const actor = desk.current!.user.profile.id
    return desk.vaults.flatMap(vault => {
      const id = vault.packet.access.vault
      if (operation._tag === "Create") return member_role(vault.packet.access,actor) === "Viewer" ? [] : [{id,label:vault.vault.name,vault}]
      return vault.vault.entries.flatMap(entry => {
        const key = entry.fields.content
        return entry.trashed === null && key._tag === "Passkey" && matches(operation,key)
          ? [{id:entry.id,label:key.username + " · " + vault.vault.name,vault}] : []
      })
    })
  })
  let selected = $state(untrack(() => choices[0]?.id ?? ""))
  const approve = Effect.gen(function* () {
    const target = choices.find(choice => choice.id === selected)
    if (!target) return yield* invalid("Choose an account or vault.")
    yield* desk.confirm(password)
    password = ""
    const operation = yield* service.request(transaction.id)
    if (JSON.stringify(operation) !== JSON.stringify(request)) return yield* invalid("Start the passkey request again.")
    if (operation._tag === "Create") {
      const existing = desk.vaults.flatMap(v => v.vault.entries)
      const result = yield* register(operation,existing,false)
      desk.selected.id = target.vault.packet.access.vault
      yield* desk.update(Change.Add({fields:[result.item]}))
      yield* service.finish(transaction.id,JSON.stringify(result.response))
      return
    }
    const key = target.vault.vault.entries.find(entry=>entry.id === selected && entry.trashed === null)?.fields.content
    if (key?._tag !== "Passkey") return yield* invalid("That passkey is no longer available.")
    const response = yield* authenticate(operation,key,desk.synced)
    yield* service.finish(transaction.id,JSON.stringify(response))
  })
</script>

<main>
  <Outline radius={20} />
  <h1>{request._tag === "Create" ? "Save a passkey" : "Sign in with a passkey"}</h1>
  <Section title={request.site}>
    <div class="form">
      {#if choices.length}
        {#if request._tag === "Create"}
          <p>Save a passkey for {request.name} on {request.rp}.</p>
          <p class="note">Everyone with access to the selected vault can sign in with this passkey.</p>
        {/if}
        <Field label={request._tag === "Create" ? "Vault" : "Account"}>
          <select bind:value={selected}>
            {#each choices as choice (choice.id)}<option value={choice.id}>{choice.label}</option>{/each}
          </select>
        </Field>
        <Field label="Confirm passphrase"><input type="password" autocomplete="current-password" bind:value={password} /></Field>
      {:else}
        <p>{request._tag === "Create" ? "You need a writable vault." : "There’s no matching passkey in your vaults."}</p>
      {/if}
      {#if desk.error}<p role="alert" class="error note">{desk.error}</p>{/if}
      <div class="actions">
        <Button disabled={desk.busy} onclick={yield* desk.handle(service.finish(transaction.id,null))}>Cancel</Button>
        <Button tone="horizon" disabled={desk.busy || !password || !selected} onclick={yield* desk.handle(approve)}>{request._tag === "Create" ? "Save passkey" : "Sign in"}</Button>
      </div>
    </div>
  </Section>
</main>

<style>
  main { display: flex; flex-direction: column; gap: 16px; width: min(560px, 100% - 24px); padding: 20px; border-radius: 20px; background: var(--bg); box-shadow: var(--overlay); position: relative; overflow-wrap: anywhere; }
</style>
