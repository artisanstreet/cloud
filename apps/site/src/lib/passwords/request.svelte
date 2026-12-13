<script lang="ts" effect>
  import { Effect } from "effect"
  import { untrack } from "svelte"
  import { Change, Crypto, denied, invalid, member_role } from "@artisanstreet/passwords"
  import { lookup, approve_device, type Request } from "@artisanstreet/passwords/exchange"
  import { approved_environment, environment_secrets } from "@artisanstreet/passwords/project"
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
  const local = $derived(desk.vaults.find(vault => vault.packet.access.vault === selected))
  const load = Effect.gen(function* () {
    if (!connection) return yield* denied("Connect to Artisan Street to review this request.")
    const next = yield* lookup(desk.platform.api,connection,text)
    const intent = next.intent
    if (intent._tag === "Environment") {
      const match = desk.vaults.find(vault => environment_secrets(vault.vault.entries,intent.project,intent.environment).length)
      selected = match?.packet.access.vault ?? ""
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
    if (!local) return yield* invalid("Select the vault that contains this project.")
    const { project, environment, variables } = intent
    const chosen = yield* approved_environment(local.vault.entries,local.packet.access,project,environment,variables)
    const data = new TextEncoder().encode(JSON.stringify(chosen))
    const box = yield* Crypto.wrap(exchange.recipient,exchange.id,data).pipe(Effect.ensuring(Effect.sync(() => data.fill(0))))
    yield* remote.decide(link,exchange.id,box)
    desk.selected.id = selected
    if (member_role(local.packet.access,session.user.profile.id) !== "Viewer") {
      yield* desk.update(Change.Audit({action:"Approved project access",subject: project + " · " + environment + " · " + intent.agent + " · " + intent.thread}))
    }
    close()
    desk.notify("Project access approved once")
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
        <p class="note">The requesting process receives these values once. Anyone who can edit or run its code may read them. The requester supplied its own name and thread.</p>
        <code>{(intent.variables.length ? intent.variables : environment_secrets(local?.vault.entries ?? [],intent.project,intent.environment).map(item => item.secret.variable)).join(", ") || "No variables in this vault."}</code>
      </div>
    {/if}
  </Section>
  <Section title="Confirm access">
    <div class="form">
      <Field label="Passphrase"><input type="password" autocomplete="current-password" bind:value={password} /></Field>
      <div class="actions">
        <Button disabled={desk.busy} onclick={yield* decide(false)}>Decline</Button>
        {#if desk.enrolled}
          <Button disabled={desk.busy} onclick={yield* decide(true,true)}>Approve with biometrics</Button>
        {/if}
        <Button tone="horizon" disabled={desk.busy || !password} onclick={yield* decide(true)}>
          {intent._tag === "Device" ? "Link device" : "Approve once"}
        </Button>
      </div>
    </div>
  </Section>
{/if}
