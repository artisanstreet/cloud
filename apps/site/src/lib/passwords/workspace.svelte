<script lang="ts" effect>
  import { Effect } from "effect"
  import type { Session } from "@artisanstreet/passwords/session"
  import { type Desk } from "./desk.svelte.ts"
  import { Page, title } from "./navigation.ts"
  import { focus_after, focus_element, focus_within } from "./focus.svelte.ts"
  import Outline from "../landing/outline.svelte"
  import Frame from "./ui/frame.svelte"
  import Button from "./ui/button.svelte"
  import Section from "./ui/section.svelte"
  import Row from "./ui/row.svelte"
  import Library from "./library.svelte"
  import Form from "./form.svelte"
  import Item from "./item.svelte"
  import Report from "./report.svelte"
  import Rail from "./rail.svelte"
  import Vaults from "./vaults.svelte"
  import Access from "./access.svelte"
  import Settings from "./settings.svelte"
  import Saving from "./saving.svelte"
  import Suggestion from "./suggestion.svelte"
  import Transfer from "./transfer.svelte"
  import PhoneRequest from "./phone-request.svelte"
  import CodeRequest from "./code-request.svelte"
  import Request from "./request.svelte"

  let { desk, session }: { desk: Desk; session: Session } = $props()
  const vault = $derived(desk.vault)
  const page = $derived(desk.page)
  const caption = $derived(title(page, desk.category))
  const popup = $derived(desk.platform.popup)
  yield* desk.observe_suggestions
  const refresh = (now: number) => {
    if (!session.preferences.connection || desk.busy || desk.conflict || desk.error || page._tag !== "List" || document.hidden || now - desk.last_sync < 30000) return Effect.void
    return desk.handle(desk.refresh())
  }
  const rail_id = $props.id()
  const open_menu = () => {
    desk.menu = true
    void focus_within(
      () => document.querySelector(".passwords .rail"),
      ['button[aria-label="Close navigation"]', "input[type=search]"],
    )
  }
  const close_menu = () => {
    desk.menu = false
    void focus_after(() => {
      const trigger = document.querySelector<HTMLElement>(".passwords .mobile")
      if (trigger && focus_element(trigger)) return null
      return document.querySelector<HTMLElement>(".passwords .frame .content")
    })
  }
  const shortcuts = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      if (desk.menu) close_menu()
      else if (page._tag === "Item" && page.via) desk.go(Page.Section({name:page.via}))
      else if (page._tag !== "List" && page._tag !== "Form" && page._tag !== "NewVault") desk.list()
    }
    if (!(event.ctrlKey || event.metaKey)) return
    if (event.key.toLowerCase() === "k") {
      event.preventDefault()
      if (matchMedia("(max-width: 720px)").matches) desk.menu = true
      void focus_after(() => {
        const input = document.querySelector<HTMLInputElement>(".passwords .rail input[type=search]")
        input?.select()
        return input
      })
    }
    if (event.shiftKey && event.key.toLowerCase() === "l") {
      event.preventDefault()
      desk.lock()
    }
  }
  yield* Effect.forever(Effect.gen(function* () {
    yield* desk.inbox
    yield* Effect.sleep(4000)
    yield* desk.retain
    yield* refresh(Date.now())
  }))
</script>

<svelte:window onkeydown={shortcuts} />
<main class="shell" class:menu={desk.menu}>
  <Outline responsive radius={20} />
  <Rail {desk} id={rail_id} onclose={close_menu} />
  <Frame {caption}>
    {#snippet heading()}
      <button type="button" class="mobile" aria-label="Passwords navigation" aria-expanded={desk.menu} aria-controls={rail_id} onclick={open_menu}>Passwords</button>
      {#if vault}
        <button type="button" class="scope" onclick={() => desk.go(Page.SwitchVault())} aria-label={"Switch vault, " + vault.vault.name}>
          <span aria-hidden="true" class="letter" data-initial={Array.from(vault.vault.name)[0]?.toUpperCase()}></span>
          <span class="ellipsis">{vault.vault.name}</span>
        </button>
      {/if}
      <span aria-hidden="true" class="slash">/</span>
      <h1 class="ellipsis">{caption}</h1>
    {/snippet}
    {#snippet actions()}
      {#if popup}
        <Button icon="arrow-right" title="Open full window" tone="quiet" aria-label="Open full window" onclick={yield* desk.handle(popup.expand)} />
      {/if}
      {#if session.preferences.connection}
        <Button icon="refresh" title={desk.synced ? "Sync now" : "Sync changes"} tone="quiet" aria-label="Sync now" disabled={desk.busy} onclick={yield* desk.handle(desk.refresh())} />
      {/if}
      <Button icon="lock" title="Lock Passwords" tone="quiet" aria-label="Lock Passwords" onclick={desk.lock} />
    {/snippet}

    {#if desk.platform.device && session.preferences.connection && desk.phone?.challenge}
      {#key desk.phone.challenge.id}
        <PhoneRequest {desk} device={desk.platform.device} connection={session.preferences.connection} challenge={desk.phone.challenge} />
      {/key}
    {/if}
    {#if desk.code_request}
      <Section>
        <Row title="Waiting for your phone" detail="Open Passwords on your phone and approve this code.">
          {#snippet action()}<Button onclick={()=>desk.code_request=null}>Cancel request</Button>{/snippet}
        </Row>
      </Section>
    {/if}
    {#if desk.incoming?.code && desk.platform.device?.codes}
      {#key desk.incoming.id}
        <CodeRequest {desk} reference={desk.incoming.id} device={desk.incoming.device.label} target={desk.incoming.code} />
      {/key}
    {:else if desk.incoming && !desk.incoming.code && page._tag!=="Request"}
      {@const incoming=desk.incoming}
      <Section>
        <Row title={"Unlock " + incoming.device.label + "?"} icon="shield-lock" detail="Review the code before you approve." onclick={()=>desk.go(Page.Request({reference:incoming.id}))} />
      </Section>
    {/if}
    {#if desk.error || desk.conflict}
      <Section>
        <div class="notice">
          <p class="error note">{desk.error || "Review the edits from the other device."}</p>
          {#if desk.conflict}
            <Button disabled={desk.busy} onclick={yield* desk.handle(desk.refresh(true))}>Keep both</Button>
          {:else}
            <Button tone="quiet" icon="x" aria-label="Dismiss" onclick={() => desk.error = ""} />
          {/if}
        </div>
      </Section>
    {/if}
    {#if desk.message}<p class="note">{desk.message}</p>{/if}
    {#if page._tag === "List" && vault}
      {#if popup && desk.platform.suggestions && desk.category === "This website"}
        {#key desk.suggestions_changed}
          <Suggestion {desk} {session} service={desk.platform.suggestions} />
        {/key}
      {/if}
      <Library {desk} local={vault} />
      {#if !popup && desk.platform.suggestions && desk.category === "All items" && !desk.query}
        {#key desk.suggestions_changed}
          <Saving {desk} {session} service={desk.platform.suggestions} welcome />
        {/key}
      {/if}
    {:else if page._tag === "Form" && vault}
      <Form {desk} kind={page.kind} entry={vault.vault.entries.find(e => e.id === page.id)} />
    {:else if page._tag === "Item" && vault}
      {@const entry = vault.vault.entries.find(e => e.id === page.id)}
      {#if entry}<Item {desk} {entry} />{:else}<Button onclick={() => desk.list()}>Return to items</Button>{/if}
    {:else if page._tag === "Section" && page.name === "Security" && vault}
      <Report {desk} />
    {:else if page._tag === "Request"}
      {#key page.reference}
        <Request {desk} {session} reference={page.reference} />
      {/key}
    {:else if page._tag === "Section" && page.name === "Settings"}
      <Settings {desk} {session} />
    {:else if page._tag === "Section" && page.name === "Import & export"}
      <Transfer {desk} />
    {:else if vault && page._tag === "Section" && page.name === "People & agents"}
      {#key vault.packet.access.vault}
        <Access {desk} {session} local={vault} />
      {/key}
    {:else if vault && page._tag === "Section" && page.name === "Activity"}
      <Section title="Activity">
        {#each vault.vault.activity as event, index (index)}
          <Row title={event.action + " · " + event.subject} detail={(event.actor === session.user.profile.id ? "You" : event.actor) + " · " + new Date(event.at).toLocaleString()} />
        {:else}
          <Row title="No changes yet" detail="Changes to items and vault access appear here." />
        {/each}
      </Section>
    {:else}
      {#key page._tag}
        <Vaults {desk} {session} creating={page._tag === "NewVault"} />
      {/key}
    {/if}
  </Frame>
</main>

<style>
  .shell {
    position: relative;
    display: grid;
    grid-template-columns: min(276px, 40%) minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    background: var(--frame);
    width: min(1320px, 100% - 40px);
    height: min(880px, 100dvh - 40px);
    padding: 7px 11px 11px 1px;
    box-shadow: var(--overlay);
    border-radius: 20px;
    overflow: clip;
  }
  h1 { font: inherit; }
  .scope { display: flex; gap: 7px; align-items: center; min-width: 0; }
  .scope, .slash, .mobile { color: var(--secondary); }
  .scope:hover, .mobile:hover { color: var(--ink); }
  .letter { width: 18px; height: 18px; display: grid; place-items: center; border-radius: 9px; font: 600 10px/15px var(--font-sans); color: var(--white); background: var(--polar-face); flex: none; }
  .letter::before { content: attr(data-initial); }
  .mobile { display: none; }
  @media (max-width: 720px) {
    .shell { width: 100%; height: calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom)); grid-template-columns: minmax(0,1fr); padding: 4px 6px 6px; }
    .mobile { display: block; }
    .shell:not(.menu) :global(.rail), .menu :global(.frame), .scope { display: none; }
  }
</style>
