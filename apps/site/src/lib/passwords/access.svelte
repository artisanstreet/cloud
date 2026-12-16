<script lang="ts" effect>
  import { Effect } from "effect"
  import { untrack } from "svelte"
  import { Change, Crypto, owner_of, invalid, denied, type Member, type Policy as AccessPolicy } from "@artisanstreet/passwords"
  import { revoke_all, revocable, type Local, type Session } from "@artisanstreet/passwords/session"
  import { available } from "@artisanstreet/passwords/grants"
  import { Page } from "./navigation.ts"
  import { focus_handoff } from "./focus.svelte.ts"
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
  const sessions = $derived((local.vault.browsers??[]).filter(grant=>grant.expires>desk.now))
  const eligible = $derived(revocable(session,desk.now))
  let confirm_all = $state(false)
  let code = $state("")
  let role = $state<"Editor" | "Viewer">("Viewer")
  let removing = $state("")
  const handoff = focus_handoff()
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
  const disconnect = (id:string) => desk.handle(Effect.gen(function* () {
    const grant=sessions.find(value=>value.id===id)
    if(!grant)return
    if(desk.platform.agents)yield* desk.platform.agents.remove(id)
    yield* desk.update(Change.EndBrowser({id,action:"Revoked browser access",subject:grant.agent+" · "+grant.thread}))
    if(desk.synced)desk.notify("Agent session revoked")
  }))
  const end_all = Effect.gen(function* () {
    yield* desk.refresh()
    const current=desk.current
    if(!current || !current.preferences.connection)return yield* denied("Connect to Artisan Street first.")
    if(desk.platform.agents){
      for(const vault of revocable(current,Date.now())){
        for(const grant of vault.vault.browsers??[])yield* desk.platform.agents.remove(grant.id)
      }
    }
    const stopped=yield* revoke_all(current,Date.now())
    yield* desk.save(stopped)
    confirm_all=false
    if(desk.synced)desk.notify("Agent access revoked across your vaults")
  })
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
            <Button tone="quiet" data-handoff-target={handoff.target(id)} onclick={() => { removing = ""; void handoff.cancel(id) }}>Cancel</Button>
            <Button tone="danger" disabled={desk.busy} onclick={yield* change_role(id, null)}>Remove access</Button>
          {:else}
            <Button disabled={desk.busy} onclick={yield* change_role(id, member.role === "Editor" ? "Viewer" : "Editor")}>{member.role === "Editor" ? "Make viewer" : "Make editor"}</Button>
            <Button icon="trash" tone="quiet" aria-label="Remove member" data-handoff-trigger={handoff.trigger(id)} onclick={() => { removing = id; void handoff.open(id) }} />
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
      <p class="note">Choose Never to block requests, Ask to approve each use or Always to allow repeated use within a grant. An item can have stricter rules.</p>
      <Policy bind:credentials={policy.credentials} bind:factors={policy.factors} />
      <div class="actions"><Button tone="horizon" disabled={desk.busy || (policy.credentials === access.policy.credentials && policy.factors === access.policy.factors)} onclick={yield* desk.handle(save)}>Save permissions</Button></div>
    </div>
  {:else}
    <Row title="Credentials" detail={access.policy.credentials} />
    <Row title="Verification codes" detail={access.policy.factors} />
  {/if}
</Section>
{#if sessions.length}
  <Section title="Browser sessions">
    {#each sessions as grant (grant.id)}
      {@const rights=grant.credentials && grant.factors ? "Login and verification code" : grant.credentials ? "Login" : grant.factors ? "One verification code" : "Ask for one verification code"}
      <Row title={grant.site} detail={grant.agent + " · " + grant.thread + " · " + rights + " until " + new Date(grant.expires).toLocaleTimeString()}>
        <span class="note">{local.vault.entries.find(value=>value.id===grant.entry)?.fields.title??"Login"} · {grant.id.slice(0,12)}</span>
        {#snippet action()}
          {#if owner || grant.actor===session.user.profile.id}
            <Button disabled={desk.busy} tone="danger" onclick={yield* disconnect(grant.id)}>Revoke</Button>
          {/if}
        {/snippet}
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
{#if link && eligible.length}
  <Section title="All vaults">
    <Row title="Revoke all agent access" detail="End browser sessions and project grants in vaults you own and your browser sessions in shared vaults. This stops future delivery after sync.">
      {#snippet action()}
        {#if confirm_all}
          <Button disabled={desk.busy} tone="quiet" data-handoff-target={handoff.target("all")} onclick={() => { confirm_all = false; void handoff.cancel("all") }}>Cancel</Button>
          <Button disabled={desk.busy} tone="danger" onclick={yield* desk.handle(end_all)}>Revoke across {eligible.length} {eligible.length===1?"vault":"vaults"}</Button>
        {:else}
          <Button disabled={desk.busy} data-handoff-trigger={handoff.trigger("all")} onclick={() => { confirm_all = true; void handoff.open("all") }}>Revoke all</Button>
        {/if}
      {/snippet}
    </Row>
  </Section>
{/if}
