<script lang="ts" effect>
  import { Effect } from "effect"
  import { description, member_role, search, matching, type Entry, type Content } from "@artisanstreet/passwords"
  import type { Local } from "@artisanstreet/passwords/session"
  import type { Desk } from "./desk.svelte.ts"
  import { filter, icons, Page, type Kind } from "./navigation.ts"
  import Button from "./ui/button.svelte"
  import Icon from "./ui/icon.svelte"
  import Section from "./ui/section.svelte"
  import Row from "./ui/row.svelte"
  import Project from "./project.svelte"
  import { retrieve } from "./code.ts"
  import { focus_after } from "./focus.svelte.ts"
  import Field from "./ui/field.svelte"

  let { desk, local }: { desk: Desk; local: Local } = $props()
  const write = $derived(member_role(local.packet.access, desk.current!.user.profile.id) !== "Viewer")
  const kind = $derived(filter[desk.category])
  const popup = $derived(desk.platform.popup)
  let armed = $state(false)
  const passkeys = $derived(desk.platform.passkeys)
  const start = Effect.gen(function* () {
    if (!passkeys || !desk.website) return
    yield* passkeys.start(desk.website)
    armed = true
  })
  const across=$derived(desk.category==="This website" || !!desk.query.trim())
  const collect=(vault:Local,items:readonly Entry[])=>items.map(entry=>({vault,entry,id:vault.packet.access.vault+"/"+entry.id}))
  const entries = $derived((across?desk.vaults:[local]).flatMap(vault=>{
    const all = vault.vault.entries
    if (desk.category === "This website") return collect(vault,search(matching(all, desk.website ?? ""), desk.query))
    return collect(vault,search(all.filter(entry =>
      (desk.category === "Trash") === (entry.trashed !== null) &&
      (desk.category !== "Favorites" || entry.favorite) &&
      (!kind || entry.fields.content._tag === kind)
    ), desk.query))
  }))
  const show=(vault:Local,entry:Entry)=>{
    desk.selected.id=vault.packet.access.vault
    desk.go(Page.Item({id:entry.id}))
  }
  let confirming=$state("")
  const autofill_id = $props.id()
  const cancel_autofill = (id: string) => {
    confirming = ""
    void focus_after(() =>
      document.querySelector<HTMLElement>(`[data-autofill-trigger="${autofill_id}:${id}"] button.summary`),
    )
  }
  const suggestions=$derived(desk.vaults.flatMap(vault=>collect(vault,vault.vault.entries.filter(entry=>{
    const type=entry.fields.content._tag
    return !entry.trashed && ((type==="Identity" && desk.site_fields?.identity) || (type==="Card" && desk.site_fields?.card))
  }))))
  const details=(entry:Entry)=>desk.handle(Effect.gen(function*(){
    if(!popup || !desk.website)return
    yield* popup.details(desk.website,entry.fields.content)
    confirming=""
    desk.notify(entry.fields.content._tag==="Card"?"Card filled":"Identity filled")
  }))
  const add = (kind: Kind = "Login") => desk.go(Page.Form({ kind, id: null }))
  const fill = (vault:Local,entry: Entry, action: "login" | "factor") => desk.handle(Effect.gen(function* () {
    if (!popup || !desk.website) return
    const site=desk.website
    const login=entry.fields.content
    const phone=action==="factor" && login._tag==="Login" && login.authenticator ? yield* retrieve(desk,vault.packet.access.vault,entry) : undefined
    yield* popup.fill(site, entry, action, phone)
    desk.notify(action === "login" ? "Login filled" : "Verification code filled")
  }))
  const quick = (content: Content) => {
    switch (content._tag) {
      case "Login": return { value: content.password, title: "Copy password" }
      case "Card": return { value: content.number, title: "Copy card number" }
      case "Secret": return { value: content.value, title: "Copy secret" }
      default: return null
    }
  }
  $effect(() => {
    const query = desk.query.trim()
    if (!query) return
    const count = entries.length
    const timer = setTimeout(() => {
      desk.announce(
        count === 0 ? "No matching items" : count === 1 ? "1 matching item" : `${count} matching items`,
        "polite",
      )
    }, 350)
    return () => clearTimeout(timer)
  })
</script>

{#snippet result(entry: Entry,vault:Local)}
  {@const content = entry.fields.content}
  {@const copy = quick(content)}
  {@const label=across && desk.vaults.length>1 ? description(content)+" · "+vault.vault.name : description(content)}
  <Row icon={icons[content._tag]} title={entry.fields.title} detail={label} onclick={() => show(vault,entry)}>
    {#snippet action()}
      {#if !entry.trashed}
        {#if desk.category === "This website" && content._tag === "Login"}
          {#if content.otp || content.authenticator?.owner===desk.current?.user.profile.id}
            <Button tone="quiet" aria-label="Fill verification code" title="Fill verification code" icon="shield-lock" disabled={desk.busy} onclick={yield* fill(vault,entry, "factor")} />
          {/if}
          <Button tone="horizon" disabled={desk.busy} onclick={yield* fill(vault,entry, "login")}>Fill</Button>
        {:else if copy?.value}
          <Button tone="quiet" icon="copy" title={copy.title} aria-label={copy.title + " for " + entry.fields.title} onclick={yield* desk.copy(copy.value)} />
        {/if}
      {/if}
      <span class="chevron" aria-hidden="true"><Icon name="chevron-right" /></span>
    {/snippet}
  </Row>
{/snippet}

{#if !desk.platform.popup && desk.category !== "This website"}
  <div class="compact"><Field label="Search passwords" search>
    <input type="search" aria-label="Search passwords" placeholder="Search passwords…" autocomplete="off" spellcheck="false" bind:value={desk.query} />
  </Field></div>
{/if}

<Section title={desk.category === "This website" ? URL.parse(desk.website ?? "")?.host ?? "This website" : desk.query ? "Search results" : desk.category}>
  {#snippet actions()}
    {#if write && desk.category !== "Trash" && kind !== "Passkey"}
      <Button icon="pencil-plus" tone="horizon" onclick={() => add(kind)}>New item</Button>
    {/if}
  {/snippet}
  {#if desk.category === "Project secrets" && write}
    <Row icon="download" title="Import a .env file" onclick={() => desk.go(Page.Section({name:"Import & export"}))} />
  {/if}
  {#if entries.length}
    {#each entries as choice (choice.id)}
      {@render result(choice.entry,choice.vault)}
    {/each}
  {:else if desk.query}
    <Row title="No matching items" detail="Try another name, website, username or tag.">
      {#snippet action()}<Button onclick={() => desk.query = ""}>Clear search</Button>{/snippet}
    </Row>
  {:else if desk.category === "All items" && write}
    <Row icon="key" title="Save a login" detail="Store a username, password and verification code." onclick={() => add()} />
    <Row icon="download" title="Import passwords" detail="Bring over items from another password manager." onclick={() => desk.go(Page.Section({ name:"Import & export" }))} />
    <Row icon="folder-code" title="Add project secrets" detail="Import a .env file or add a variable." onclick={() => { desk.category = "Project secrets"; desk.go(Page.Section({ name:"Import & export" })) }} />
  {:else if desk.category === "This website"}
    <Row title={desk.website ? "No matching logins" : "Open a secure website to fill a login"} detail="Only exact website matches can be filled." />
  {:else if desk.category === "Trash"}
    <Row title="Trash is empty" />
  {:else if desk.category === "Favorites"}
    <Row title="No favorites" detail="Open an item and choose Add to favorites." />
  {:else if desk.category === "Project secrets"}
    <Row title="No project secrets" detail="Add a variable here or start from a project folder." />
  {:else if desk.category === "Passkeys"}
    <Row title="No passkeys" detail="Passkeys you create with the Chrome extension appear here." />
  {:else}
    <Row title="No items in this view" />
  {/if}
</Section>
{#if desk.category==="Project secrets" && desk.platform.toolkit}
  <Project {desk} {local} toolkit={desk.platform.toolkit} />
{/if}
{#if desk.category === "This website" && desk.website && passkeys}
  {#if suggestions.length}
    <Section title="Autofill">
      {#each suggestions as choice (choice.id)}
        {@const content=choice.entry.fields.content}
        {@const panel_id=`${autofill_id}-${choice.id}`}
        <div data-autofill-trigger="{autofill_id}:{choice.id}">
          <Row icon={icons[content._tag]} title={choice.entry.fields.title}
            detail={description(content)+" · "+choice.vault.vault.name}
            expanded={confirming===choice.id}
            controls={panel_id}
            onclick={()=>confirming=confirming===choice.id?"":choice.id} />
        </div>
        {#if confirming===choice.id}
          <div id={panel_id} class="form">
            <p class="note">Fill {content._tag==="Card"?"payment details, including the security code":"identity and address fields"} on {desk.website}?</p>
            <div class="actions">
              <Button disabled={desk.busy} tone="quiet" onclick={()=>cancel_autofill(choice.id)}>Cancel</Button>
              <Button disabled={desk.busy} tone="horizon" onclick={yield* details(choice.entry)}>{content._tag==="Card"?"Fill card":"Fill identity"}</Button>
            </div>
          </div>
        {/if}
      {/each}
    </Section>
  {/if}
  {#if desk.current?.preferences.connection}
    <Section title="Agent access">
      <Row icon="bot-id" title="Review agent request" detail={desk.browser_request ? "A request is waiting for this sign-in." : "Approve a login or verification code on this tab."} onclick={() => desk.go(Page.Request({reference:desk.browser_request??""}))} />
    </Section>
  {/if}
  <Section title="Passkeys">
    {#if armed}
      <Row title="Continue on the website" detail="Start sign-in or registration within a minute. Passwords will ask you to confirm.">
        {#snippet action()}<Button onclick={yield* desk.handle(Effect.tap(passkeys.cancel, () => Effect.sync(() => { armed = false })))}>Cancel</Button>{/snippet}
      </Row>
    {:else}
      <Row title="Use a passkey" detail="Handle the next passkey prompt on this site for one minute. Chrome’s other providers pause until then." icon="shield-lock" onclick={yield* desk.handle(start)} />
    {/if}
  </Section>
{/if}
{#if desk.category === "All items" && !desk.current?.preferences.connection}
  <Section title="Sync">
    <Row title="Only on this device" detail="Connect your Artisan account to sync encrypted vaults, or save a backup.">
      {#snippet action()}<Button onclick={() => desk.go(Page.Section({ name:"Settings" }))}>Set up sync</Button>{/snippet}
    </Row>
  </Section>
{/if}

<style>
  .compact { display: none; }
  .chevron { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; color: var(--secondary); pointer-events: none; }
  @media (max-width: 720px) { .compact { display: block; } }
</style>
