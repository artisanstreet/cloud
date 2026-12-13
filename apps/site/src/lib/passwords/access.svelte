<script lang="ts" effect>
  import { Effect } from "effect"
  import { untrack } from "svelte"
  import { Change, Crypto, owner_of, invalid, denied, type Member, type Policy as AccessPolicy } from "@artisanstreet/passwords"
  import type { Local, Session } from "@artisanstreet/passwords/session"
  import { available } from "@artisanstreet/passwords/grants"
  import { Page } from "./navigation.ts"
  import type { Desk } from "./desk.svelte.ts"
  import Section from "./ui/section.svelte"
  import Row from "./ui/row.svelte"
  import Field from "./ui/field.svelte"
  import Button from "./ui/button.svelte"
  import Policy from "./policy.svelte"

  let { desk, session, local }: { desk: Desk; session: Session; local: Local } = $props()
  const access = $derived(local.packet.access)
  const owner = $derived(owner_of(access) === session.user.profile.id)
  const link = $derived(session.preferences.connection)
  let code = $state("")
  let role = $state<"Editor" | "Viewer">("Viewer")
  let removing = $state("")
  let policy = $state<AccessPolicy>(untrack(() => ({...local.packet.access.policy})))
  const update = (action: string, subject: string, members: readonly Member[], policy: AccessPolicy) =>
    desk.update(Change.Audit({action,subject}), {members, policy})
  const add = Effect.gen(function* () {
    if (!link) return yield* denied("Set up sync to add a member.")
    const id = code.trim()
    if (!/^[a-zA-Z0-9_-]{43}$/.test(id)) return yield* invalid("Use the sharing code from the other person’s Passwords settings.")
    if (access.members.some(member => member.profile.id === id)) return yield* invalid("That person is already a member.")
    const profile = yield* desk.platform.api.profile(link, id)
    if (profile.id !== id || Crypto.identity_id(profile) !== id) return yield* invalid("This person’s sharing code didn’t match.")
    yield* update("Added " + role.toLowerCase(), id, [...access.members,{profile,role}], access.policy)
    code = ""
  })
  const change_role = (id: string, role: "Editor" | "Viewer" | null) => desk.handle(Effect.gen(function* () {
    const members = access.members.flatMap(member => member.profile.id !== id ? [member] : role ? [{...member, role}] : [])
    yield* update(role ? "Changed role to " + role : "Removed member", id, members, access.policy)
    removing = ""
  }))
  const disconnect = (ticket:import("@artisanstreet/passwords/agent").Ticket) => desk.handle(Effect.gen(function* () {
    if (!desk.platform.agents) return
    yield* desk.platform.agents.remove(ticket)
    desk.tickets = yield* desk.platform.agents.list
    desk.notify("Agent session revoked")
  }))
  const revoke = (id:string) => desk.handle(Effect.gen(function* () {
    const grant = local.vault.grants.find(value=>value.id === id)
    if (!grant) return
    yield* desk.update(Change.Grants({grants:local.vault.grants.filter(value=>value.id !== id),action:"Revoked project access",subject:grant.agent + " · " + grant.thread}))
    if (desk.synced) desk.notify("Project access revoked")
  }))
  const save = Effect.gen(function* () {
    yield* update("Changed agent access", local.vault.name, access.members, $state.snapshot(policy))
    desk.notify("Agent permissions saved")
  })
</script>

<Section title="Members">
  {#each access.members as member (member.profile.id)}
    {@const id = member.profile.id}
    <Row title={id === session.user.profile.id ? "You" : member.role} detail={id === session.user.profile.id ? member.role : id} icon="user">
      {#snippet action()}
        {#if owner && member.role !== "Owner"}
          {#if removing === id}
            <Button tone="quiet" onclick={() => removing = ""}>Cancel</Button>
            <Button tone="danger" disabled={desk.busy} onclick={yield* change_role(id, null)}>Remove access</Button>
          {:else}
            <Button disabled={desk.busy} onclick={yield* change_role(id, member.role === "Editor" ? "Viewer" : "Editor")}>{member.role === "Editor" ? "Make viewer" : "Make editor"}</Button>
            <Button icon="trash" tone="quiet" aria-label="Remove member" onclick={() => removing = id} />
          {/if}
        {:else}
          <Button icon="copy" title="Copy sharing code" aria-label="Copy sharing code" onclick={yield* desk.copy(id,"Sharing code copied")} />
        {/if}
      {/snippet}
    </Row>
  {/each}
  {#if owner && link}
    <div class="form">
      <p class="note">Ask the person for their sharing code. Members can read all items, including Trash and previous versions. Editors can also change them.</p>
      <Field label="Sharing code"><input autocomplete="off" bind:value={code} maxlength="64" spellcheck="false" /></Field>
      <Field label="Role"><select bind:value={role}><option>Viewer</option><option>Editor</option></select></Field>
      <div class="actions"><Button tone="horizon" disabled={!code.trim() || desk.busy} onclick={yield* desk.handle(add)}>Add member</Button></div>
    </div>
  {:else if !link}
    <Row title="Set up sync to share this vault" onclick={() => desk.go(Page.Section({name:"Settings"}))} />
  {/if}
</Section>
<Section title="Agent access">
  {#if owner}
    <div class="form">
      <p class="note">Never blocks agent requests. Ask requires your approval each time. Always allows use within a grant. Individual items can have stricter rules.</p>
      <Policy bind:credentials={policy.credentials} bind:factors={policy.factors} />
      <div class="actions"><Button tone="horizon" disabled={desk.busy || (policy.credentials === access.policy.credentials && policy.factors === access.policy.factors)} onclick={yield* desk.handle(save)}>Save permissions</Button></div>
    </div>
  {:else}
    <Row title="Credentials" detail={access.policy.credentials} />
    <Row title="Verification codes" detail={access.policy.factors} />
  {/if}
</Section>
{#if desk.tickets.some(ticket => ticket.vault===access.vault && ticket.expires>desk.now)}
  <Section title="Browser sessions">
    {#each desk.tickets.filter(ticket=>ticket.vault===access.vault && ticket.expires>desk.now) as ticket (ticket.recipient)}
      <Row title={ticket.site} detail={ticket.agent + " · " + ticket.thread + " · " + (ticket.action==="login" ? "Login" : "Verification code") + " until " + new Date(ticket.expires).toLocaleTimeString()}>
        {#snippet action()}<Button disabled={desk.busy} tone="danger" onclick={yield* disconnect(ticket)}>Revoke</Button>{/snippet}
      </Row>
    {/each}
  </Section>
{/if}
{#if local.vault.grants.length}
  <Section title="Project access">
    {#each local.vault.grants as grant (grant.id)}
      {@const usage = session.status?.usage.find(value=>value.id === grant.id)}
      {@const status = grant.expires <= desk.now ? "Expired" : available(access,local.vault,grant,desk.now).length ? "Until " + new Date(grant.expires).toLocaleString() : "Paused by permissions or missing variables"}
      <Row title={grant.project + " · " + grant.environment} detail={grant.agent + " · " + grant.thread + " · " + status}>
        <span class="note">{grant.entries.map(value=>value.variable).join(", ")}</span>
        {#if usage?.last_used_at}<span class="note">Last used {new Date(usage.last_used_at).toLocaleString()} · {usage.uses} refreshes</span>{/if}
        {#snippet action()}
          {#if owner}<Button tone="danger" disabled={desk.busy} onclick={yield* revoke(grant.id)}>{desk.now >= grant.expires ? "Remove" : "Revoke"}</Button>{/if}
        {/snippet}
      </Row>
    {/each}
  </Section>
{/if}
{#if link}
  <Section title="Requests">
    <Row title="Review a request" detail="Paste the request link from your device or agent." onclick={() => desk.go(Page.Request({reference:""}))} />
  </Section>
{/if}
