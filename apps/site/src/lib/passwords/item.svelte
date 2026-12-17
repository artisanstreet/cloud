<script lang="ts" effect>
  import { Effect, Schema } from "effect"
  import { Change, totp, member_role, decode, type Entry, type Fields } from "@artisanstreet/passwords"
  import { destinations } from "@artisanstreet/passwords/transfer"
  import Relocate from "./relocate.svelte"
  import type { Desk } from "./desk.svelte.ts"
  import { contacts, contact_names } from "./draft.ts"
  import { Page } from "./navigation.ts"
  import { focus_handoff } from "./focus.svelte.ts"
  import Section from "./ui/section.svelte"
  import Authenticator from "./authenticator.svelte"
  import Value from "./ui/value.svelte"
  import Row from "./ui/row.svelte"
  import Button from "./ui/button.svelte"

  let { desk, entry }: { desk: Desk; entry: Entry } = $props()
  const write = $derived(member_role(desk.vault!.packet.access, desk.current!.user.profile.id) !== "Viewer")
  let confirm = $state(false)
  let relocating = $state(false)
  const handoff = focus_handoff()
  const targets = $derived(desk.current && desk.vault ? destinations(desk.current, desk.vault.packet.access.vault) : [])
  let previous = $state<number | null>(null)
  const selected = $derived(previous !== null ? entry.history[previous] : undefined)
  const fields = $derived(selected?.fields ?? entry.fields)
  const content = $derived(fields.content)
  const code = $derived(content._tag === "Login" && content.otp ? totp(content.otp, desk.now) : null)
  const via = $derived(desk.page._tag === "Item" ? desk.page.via : undefined)
  const back = () => via ? Page.Section({name:via}) : Page.List()
  const change = (action: Change) => desk.handle(desk.update(action, undefined, back()))
  const restore = (fields: Fields) => desk.handle(Effect.gen(function* () {
    yield* desk.update(Change.Edit({id:entry.id,fields}))
    previous = null
    desk.notify("Version restored")
  }))
  const attachment = (name: string, data: string) => desk.handle(Effect.gen(function* () {
    const bytes = yield* decode(Schema.Uint8ArrayFromBase64, data, "Passwords couldn’t read this attachment.")
    yield* desk.download(name, new Blob([new Uint8Array(bytes)], { type: "application/octet-stream" }))
  }))
</script>

<Section title={fields.title}>
  {#snippet actions()}
    <Button icon="chevron-left" onclick={() => desk.go(back())}>Back</Button>
    {#if write && !entry.trashed && !selected}
      <Button icon="pencil" tone="horizon" onclick={() => desk.go(Page.Form({ kind:content._tag, id:entry.id, via }))}>Edit</Button>
    {/if}
  {/snippet}
  {#if selected}
    <Row title="Previous version" detail={new Date(selected.at).toLocaleString()}>
      {#snippet action()}
        <Button onclick={() => previous = null}>Current version</Button>
        {#if write && !entry.trashed}
          <Button tone="horizon" onclick={yield* restore(selected.fields)} disabled={desk.busy}>Restore version</Button>
        {/if}
      {/snippet}
    </Row>
  {/if}
  {#if content._tag === "Login"}
    <Value {desk} label="Username" value={content.username} />
    <Value {desk} label="Password" value={content.password} secret />
    {#if code}
      <Row title="Verification code" detail={"Refreshes in " + code.remaining + " s"}>
        <code>{code.code}</code>
        {#snippet action()}<Button icon="copy" tone="quiet" aria-label="Copy verification code" title="Copy verification code" onclick={yield* desk.copy(code.code)} />{/snippet}
      </Row>
    {:else if !selected && !entry.trashed}
      <Authenticator {desk} login={content} {entry} {write} />
    {/if}
    {#if content.website}
      <Row title="Website">
        <a href={content.website} target="_blank" rel="noreferrer noopener">{content.website}</a>
        {#snippet action()}<Button icon="copy" tone="quiet" aria-label="Copy website" onclick={yield* desk.copy(content.website)} />{/snippet}
      </Row>
    {/if}
  {:else if content._tag === "Card"}
    <Value {desk} label="Cardholder" value={content.holder} />
    <Value {desk} label="Card number" value={content.number} secret />
    <Value {desk} label="Expiration" value={content.expiry} />
    <Value {desk} label="Security code" value={content.code} secret />
  {:else if content._tag === "Identity"}
    {#each contacts as key (key)}
      <Value {desk} label={contact_names[key]} value={content[key]} />
    {/each}
  {:else if content._tag === "Secret"}
    <Value {desk} label="Project" value={content.project} />
    <Value {desk} label="Environment" value={content.environment} />
    <Value {desk} label="Variable" value={content.variable} mono />
    <Value {desk} label={content.format === "json" ? "JSON" : "Value"} value={content.value} secret />
  {:else if content._tag === "Passkey"}
    <Value {desk} label="Website" value={content.rp} />
    <Value {desk} label="Username" value={content.username} />
  {/if}
  <Value {desk} label="Notes" value={fields.notes} secret={content._tag === "Note"} />
  <Value {desk} label="Tags" value={fields.tags.join(", ")} />
  {#each fields.attachments as file (file)}
    <Row title={file.name} icon="file-text">
      {#snippet action()}<Button icon="download" onclick={yield* attachment(file.name, file.data)}>Download</Button>{/snippet}
    </Row>
  {/each}
  <Row title="Last edited" detail={new Date(entry.updated).toLocaleString()}>
    {#snippet action()}
      {#if write && !entry.trashed}
        <Button icon="sparkles" disabled={desk.busy} onclick={yield* desk.handle(desk.update(Change.Favorite({id:entry.id})))}>
          {entry.favorite ? "Remove from favorites" : "Add to favorites"}
        </Button>
      {/if}
    {/snippet}
  </Row>
</Section>
{#if entry.history.length}
  <Section title="Version history">
    {#each entry.history as version, index (version)}
      <Row title={version.fields.title} detail={new Date(version.at).toLocaleString()} onclick={() => previous = index} />
    {/each}
  </Section>
{/if}
{#if write && !entry.trashed && !selected && relocating && targets.length && desk.vault}
  <Relocate {desk} {entry} {targets} source={desk.vault} close={() => relocating=false} />
{:else if write}
  <div class="actions">
    {#if !entry.trashed}
      {#if !selected && targets.length}
        <Button icon="folder" disabled={desk.busy} onclick={() => relocating=true}>Move or copy</Button>
      {/if}
      <Button icon="trash" disabled={desk.busy} onclick={yield* change(Change.Trash({id:entry.id}))}>Move to Trash</Button>
    {:else if confirm}
      <p class="note">This removes the item and all its previous versions.</p>
      <Button data-handoff-target={handoff.target()} onclick={() => { confirm = false; void handoff.cancel() }}>Cancel</Button>
      <Button tone="danger" disabled={desk.busy} onclick={yield* change(Change.Purge({id:entry.id}))}>Delete permanently</Button>
    {:else}
      <Button icon="trash" data-handoff-trigger={handoff.trigger()} onclick={() => { confirm = true; void handoff.open() }}>Delete permanently</Button>
      <Button tone="horizon" disabled={desk.busy} onclick={yield* change(Change.Restore({id:entry.id}))}>Restore</Button>
    {/if}
  </div>
{/if}
