<script lang="ts" effect>
  import { Effect } from "effect"
  import { Change, owner_of, invalid, member_role } from "@artisanstreet/passwords"
  import { add_vault, remove_vault, trusted, type Session, type Local } from "@artisanstreet/passwords/session"
  import type { Desk } from "./desk.svelte.ts"
  import { Page } from "./navigation.ts"
  import { focus_after } from "./focus.svelte.ts"
  import Button from "./ui/button.svelte"
  import Section from "./ui/section.svelte"
  import Row from "./ui/row.svelte"
  import Field from "./ui/field.svelte"

  let { desk, session, creating = false }: { desk: Desk; session: Session; creating?: boolean } = $props()
  let name = $state("")
  let prompt = $state<"rename" | "remove" | null>(null)
  const prompt_id = $props.id()
  const cancel_prompt = () => {
    const previous = prompt
    prompt = null
    if (previous) {
      void focus_after(() =>
        document.querySelector<HTMLElement>(`[data-vault-prompt="${prompt_id}:${previous}"] button.summary`),
      )
    }
  }
  const vault = $derived(desk.vault)
  const owned = $derived(vault && owner_of(vault.packet.access) === session.user.profile.id)
  const invitations = $derived(session.vaults.filter(v => !trusted(session, v)))
  const create = Effect.gen(function* () {
    if (!name.trim()) return yield* invalid("Enter a name for this vault.")
    const updated = yield* add_vault(session, name, Date.now())
    yield* desk.save(updated)
    desk.select(updated.vaults.at(-1)!.packet.access.vault)
  })
  const remove = (local: Local) => desk.handle(Effect.gen(function* () {
    if (name !== local.vault.name) return yield* invalid("Type the vault’s full name to confirm.")
    yield* desk.save(yield* remove_vault(session, desk.platform.api, local.packet.access.vault))
    prompt = null
    desk.selected.id = ""
    name = ""
  }))
  const rename = Effect.gen(function* () {
    if (!name.trim()) return yield* invalid("Enter a name for this vault.")
    yield* desk.update(Change.Rename({name}))
    prompt = null
  })
  const accept = (local: Local, yes: boolean) => desk.handle(Effect.gen(function* () {
    const preferences = session.preferences
    const id = local.packet.access.vault
    const owner = owner_of(local.packet.access)
    const next = yes ? { ...preferences, accepted: [...preferences.accepted, {id, owner}] } : { ...preferences, hidden: [...preferences.hidden, id] }
    yield* desk.persist({ ...session, preferences: next, vaults: session.vaults.filter(item => yes || item !== local) })
    if (yes) desk.select(id)
  }))
</script>

{#if creating}
  <Section title="New vault">
    <div class="form">
      <Field label="Vault name"><input type="text" bind:value={name} maxlength="256" placeholder="Work" /></Field>
      <p class="note">You’re the only member. You can invite people and set agent permissions later.</p>
      <div class="actions">
        <Button onclick={() => desk.go(Page.SwitchVault())}>Cancel</Button>
        <Button tone="horizon" disabled={desk.busy || !name.trim()} onclick={yield* desk.handle(create)}>Create vault</Button>
      </div>
    </div>
  </Section>
{:else}
  <Section title="Vaults">
    {#snippet actions()}
      <Button icon="folder-plus" tone="horizon" onclick={() => desk.go(Page.NewVault())}>New vault</Button>
    {/snippet}
    {#each desk.vaults as local (local.packet.access.vault)}
      {@const access = local.packet.access}
      {@const count = local.vault.entries.filter(item => !item.trashed).length}
      <Row title={local.vault.name} icon={local === vault ? "circle-check" : "folder"}
        detail={(member_role(access, session.user.profile.id) ?? "") + " · " + count + (count === 1 ? " item" : " items")}
        onclick={() => desk.select(access.vault)} />
    {:else}
      <Row title="No vaults on this device" detail="Create a vault or accept an invitation." />
    {/each}
  </Section>
  {#if invitations.length}
    <Section title="Invitations">
      {#each invitations as invitation (invitation.packet.access.vault)}
        <div class="form">
          <p>{invitation.vault.name}</p>
          <p class="note">Confirm this sharing code with the owner before accepting.</p>
          <code>{owner_of(invitation.packet.access)}</code>
          <div class="actions">
            <Button disabled={desk.busy} onclick={yield* accept(invitation,false)}>Decline</Button>
            <Button tone="horizon" disabled={desk.busy} onclick={yield* accept(invitation,true)}>Accept</Button>
          </div>
        </div>
      {/each}
    </Section>
  {/if}
  {#if vault && owned}
    <Section title={vault.vault.name}>
      <Row title="People & agents" detail="Manage vault members and agent access." onclick={() => desk.go(Page.Section({name:"People & agents"}))} />
      <div data-vault-prompt="{prompt_id}:rename">
        <Row title="Rename vault" expanded={prompt === "rename"} controls={prompt_id} onclick={() => { prompt = prompt === "rename" ? null : "rename"; name = prompt ? vault.vault.name : "" }} />
      </div>
      <div data-vault-prompt="{prompt_id}:remove">
        <Row title="Delete vault" expanded={prompt === "remove"} controls={prompt_id} onclick={() => { prompt = prompt === "remove" ? null : "remove"; name = "" }} />
      </div>
      {#if prompt}
        <div id={prompt_id} class="form">
          {#if prompt === "remove"}<p class="note">This permanently deletes the vault and its contents for every member. Back it up before continuing.</p>{/if}
          <Field label={prompt === "rename" ? "Vault name" : "Type “" + vault.vault.name + "” to delete"}><input bind:value={name} maxlength="256" autocomplete="off" /></Field>
          <div class="actions">
            <Button onclick={cancel_prompt}>Cancel</Button>
            {#if prompt === "remove"}
              <Button tone="danger" disabled={desk.busy || name !== vault.vault.name} onclick={yield* remove(vault)}>Delete vault</Button>
            {:else}
              <Button tone="horizon" disabled={desk.busy} onclick={yield* desk.handle(rename)}>Save</Button>
            {/if}
          </div>
        </div>
      {/if}
    </Section>
  {/if}
{/if}
