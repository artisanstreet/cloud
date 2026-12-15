<script lang="ts" effect>
  import { Effect, Redacted } from "effect"
  import type { Connection } from "@artisanstreet/passwords/api"
  import type { Session } from "@artisanstreet/passwords/session"
  import { providers, type Provider, type Vault, type Credential } from "@artisanstreet/passwords/editor/model"
  import type { Engine } from "@artisanstreet/passwords/editor/protocol"
  import { available, entry, remove, reveal, save } from "@artisanstreet/passwords/editor/vault"
  import type { Desk } from "../desk.svelte.ts"
  import Button from "../ui/button.svelte"
  import Row from "../ui/row.svelte"
  import Field from "../ui/field.svelte"
  import Value from "../ui/value.svelte"

  let { desk, session, connection, vault, engine, name }: {
    desk: Desk; session: Session; connection: Connection; vault: Vault; engine: Engine; name: string
  } = $props()
  const packet = $derived(entry(vault, engine))
  const saved = $derived(!!packet?.ciphertext)
  const waiting = $derived(!!packet?.ciphertext && !available(session.user, packet))
  const choices = $derived((Object.keys(providers) as Provider[]).filter(id => providers[id].engine === engine))
  let provider = $state<Provider | null>(null)
  const selected = $derived(provider ?? choices[0]!)
  let mode = $state<"closed" | "manage" | "edit" | "remove">("closed")
  let secret = $state("")
  let opened = $state.raw<Redacted.Redacted<Credential> | null>(null)
  const value = $derived(opened && Redacted.value(opened))
  const close = () => {
    mode = "closed"
    secret = ""
    opened = null
    provider = null
  }
  const manage = Effect.gen(function* () {
    if (!saved) {
      mode = "edit"
      return
    }
    if (!waiting) {
      opened = yield* reveal(session.user, vault, engine)
      provider = Redacted.value(opened).kind
    }
    mode = "manage"
  })
  const submit = Effect.gen(function* () {
    const deleting = mode === "remove"
    const next = deleting
      ? yield* remove(session.user, vault, engine)
      : yield* save(session.user, vault, {kind: selected, secret: secret.trim()})
    yield* desk.platform.api.editor_write(connection, next)
    close()
    yield* desk.refresh_editor
    desk.notify(deleting ? "Credential removed" : "Credential saved")
  })
</script>

<Row title={name} icon={saved ? "key" : "folder"} detail={waiting ? "Waiting for a computer that has this credential" : saved ? "Saved in this vault" : providers[selected].name}>
  {#snippet action()}
    {#if mode === "closed"}
      <Button disabled={desk.busy} aria-label={(saved ? "Manage " : "Add ") + name + " credential"} onclick={yield* desk.handle(manage)}>{saved ? "Manage" : "Add"}</Button>
    {:else}
      <Button tone="quiet" icon="x" aria-label={"Close " + name} onclick={close} />
    {/if}
  {/snippet}
</Row>
{#if mode === "manage"}
  {#if value}
    <Value {desk} label={providers[value.kind].name} value={value.secret} secret />
  {/if}
  <div class="form">
    {#if waiting}
      <p class="note">Open Artisan Editor on a computer that has this credential, or replace it if you no longer have that computer.</p>
    {/if}
    <div class="actions">
      <Button onclick={() => mode = "remove"}>Remove</Button>
      <Button onclick={() => mode = "edit"}>Replace</Button>
    </div>
  </div>
{:else if mode === "edit"}
  <div class="form">
    {#if choices.length > 1}
      <Field label="Credential type">
        <select value={selected} onchange={(event) => { provider = choices.find(choice => choice === event.currentTarget.value) ?? null; secret = "" }}>
          {#each choices as choice (choice)}<option value={choice}>{providers[choice].name}</option>{/each}
        </select>
      </Field>
    {/if}
    <Field label={providers[selected].name}>
      <input type="password" bind:value={secret} autocomplete="off" spellcheck="false" maxlength="16384" />
    </Field>
    <p class="note">This credential is encrypted for your allowed computers, including computers you add later.</p>
    <div class="actions">
      <Button onclick={close}>Cancel</Button>
      <Button tone="horizon" disabled={desk.busy || !secret.trim()} onclick={yield* desk.handle(submit)}>{saved ? "Replace credential" : "Save credential"}</Button>
    </div>
  </div>
{:else if mode === "remove"}
  <div class="form">
    <p class="note">Remove this credential from the vault and synced computers? To revoke the key itself, remove it at the provider.</p>
    <div class="actions">
      <Button onclick={close}>Cancel</Button>
      <Button tone="danger" disabled={desk.busy} onclick={yield* desk.handle(submit)}>Remove credential</Button>
    </div>
  </div>
{/if}
