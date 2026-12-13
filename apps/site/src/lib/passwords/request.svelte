<script lang="ts" effect>
  import { Effect } from "effect"
  import { untrack } from "svelte"
  import { type Secret, denied, invalid, owner_of } from "@artisanstreet/passwords"
  import { lookup, approve_device, type Request } from "@artisanstreet/passwords/exchange"
  import { prepare, staging, preview } from "@artisanstreet/passwords/provision"
  import { environment_secrets } from "@artisanstreet/passwords/project"
  import type { Session } from "@artisanstreet/passwords/session"
  import { Page } from "./navigation.ts"
  import type { Desk } from "./desk.svelte.ts"
  import Field from "./ui/field.svelte"
  import Section from "./ui/section.svelte"
  import Row from "./ui/row.svelte"
  import Button from "./ui/button.svelte"

  let { desk, session, reference }: { desk: Desk; session: Session; reference: string } = $props()
  const connection = $derived(session.preferences.connection)
  let text = $state(untrack(() => reference))
  let request = $state.raw<Request | null>(null)
  let password = $state("")
  let selected = $state("")
  let minutes = $state(0)
  let uploaded = $state.raw<readonly Secret[]>([])
  const local = $derived(desk.vaults.find(vault => vault.packet.access.vault === selected))
  const plan = $derived(local && request?.intent._tag === "Environment" ? preview(local,request.intent,uploaded) : null)
  const ongoing = $derived(plan?.ongoing && local && owner_of(local.packet.access) === session.user.profile.id)
  const blocked = $derived(request?.intent._tag === "Environment" && !plan?.valid)
  const load = Effect.gen(function* () {
    if (!connection) return yield* denied("Connect to Artisan Street to review this request.")
    const next = yield* lookup(desk.platform.api,connection,text)
    const intent = next.intent
    if (intent._tag === "Environment") {
      const match = desk.vaults.find(vault => environment_secrets(vault.vault.entries,intent.project,intent.environment).length)
      uploaded = yield* staging(next)
      selected = match?.packet.access.vault ?? (desk.vaults.length === 1 ? desk.vaults[0]!.packet.access.vault : "")
      minutes = 0
    }
    request = next
  })
  const close = () => {
    if (location.hash.startsWith("#request=")) desk.platform.clear_request()
    desk.list()
  }
  const decide = (approve: boolean, biometric = false) => desk.handle(Effect.gen(function* () {
    const link = connection
    const pending = request
    if (!link || !pending) return
    const { intent, exchange } = pending
    const remote = desk.platform.api
    if (!approve) {
      yield* remote.decide(link,exchange.id,null)
      close()
      desk.notify("Request declined")
      return
    }
    const reviewed = local?.packet.signature
    const target = selected
    const duration = ongoing ? minutes : 0
    yield* desk.confirm(password,biometric)
    password = ""
    yield* desk.refresh()
    if (desk.current?.preferences.connection?.device !== link.device || request !== pending || desk.page._tag !== "Request") return
    if (intent._tag === "Device") {
      yield* approve_device(remote,link,session.user,pending)
      close()
      desk.notify("Device linked")
      yield* desk.refresh()
      return
    }
    if (!local || !reviewed || target !== selected || reviewed !== local.packet.signature) return yield* invalid("The vault changed during review. Confirm the variables again.")
    const { next, box } = yield* prepare(desk.current,target,pending,duration,Date.now())
    yield* desk.save(next)
    if (!desk.synced || desk.page._tag !== "Request" || !desk.current) return
    yield* remote.decide(link,exchange.id,box)
    desk.selected.id = target
    close()
    desk.notify(duration ? "Project access granted" : "Project access approved once")
  }))
  const automatic = Effect.gen(function* () {
    while (desk.busy) yield* Effect.sleep(100)
    if (connection && reference && !request && text === reference) yield* desk.handle(load)
  })
  yield* automatic
</script>

{#if !connection}
  <Section title="Review request">
    <Row title="Set up sync to approve requests" onclick={() => desk.go(Page.Section({name:"Settings"}))} />
  </Section>
{:else if !request}
  <Section title="Review request">
    <div class="form">
      <Field label="Request link"><input type="text" autocomplete="off" bind:value={text} spellcheck="false" /></Field>
      <div class="actions">
        <Button onclick={close}>Cancel</Button>
        <Button tone="horizon" disabled={desk.busy || !text} onclick={yield* desk.handle(load)}>Review</Button>
      </div>
    </div>
  </Section>
{:else}
  {@const intent = request.intent}
  <Section title={intent._tag === "Device" ? "Link a device" : "Project access"}>
    {#if intent._tag === "Device"}
      <Row icon="device-laptop" title={intent.label} detail="Full access to your account’s synced vaults, including all passwords, verification keys and future changes." />
      <div class="form">
        <p class="note">Only approve a device you control. Check that this code matches the one shown on that device.</p>
        <code>{request.exchange.id.slice(0,12)}</code>
      </div>
    {:else}
      <Row icon="bot-id" title={intent.agent} detail={intent.thread} />
      <Row icon="folder-code" title={intent.project} detail={intent.environment} />
      <div class="form">
        <Field label="Vault">
          <select bind:value={selected}>
            <option value="">Choose a vault</option>
            {#each desk.vaults as vault (vault.packet.access.vault)}
              <option value={vault.packet.access.vault}>{vault.vault.name}</option>
            {/each}
          </select>
        </Field>
        <p class="note">The requester supplied the name and thread above. Anyone who can change or run the requesting code may read these values.</p>
        {#if uploaded.length}<p class="note">New variables will be saved in this vault. Existing values stay unchanged. Everyone in the vault can read imported variables.</p>{/if}
        {#if intent.duration && ongoing}
          <Field label="Access">
            <select bind:value={minutes} disabled={desk.busy}>
              <option value={0}>This run only</option>
              {#each Array.from(new Set([15,60,1440,10080,43200,intent.duration])).filter(time => time <= intent.duration) as time (time)}
                <option value={time}>Until {new Date(desk.now + time * 60000).toLocaleString([], {dateStyle:"medium",timeStyle:"short"})}</option>
              {/each}
            </select>
          </Field>
          {#if minutes}<p class="note">This also grants access to future changes to the listed values. Revoke access in People & agents.</p>{/if}
        {:else if intent.duration && plan?.valid}
          <p class="note">Approval applies to this run. Only the owner can grant ongoing access, and each variable must allow Always.</p>
        {/if}
      </div>
      {#if local}
        {#each plan?.rows ?? [] as row (row.variable)}
          <Row title={row.variable} detail={row.status + " · " + row.allowed} />
        {:else}
          <Row title="No variables in this environment" />
        {/each}
      {/if}
    {/if}
  </Section>
  <Section title="Confirm access">
    <div class="form">
      <Field label="Passphrase"><input type="password" autocomplete="current-password" bind:value={password} /></Field>
      <div class="actions">
        <Button disabled={desk.busy} onclick={yield* decide(false)}>Decline</Button>
        {#if desk.enrolled}
          <Button disabled={desk.busy || blocked} onclick={yield* decide(true,true)}>Approve with biometrics</Button>
        {/if}
        <Button tone="horizon" disabled={desk.busy || !password || blocked} onclick={yield* decide(true)}>
          {intent._tag === "Device" ? "Link device" : ongoing && minutes ? "Grant access" : "Approve once"}
        </Button>
      </div>
    </div>
  </Section>
{/if}
