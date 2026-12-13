<script lang="ts" effect>
  import { Effect } from "effect"
  import { description, member_role, search, matching, type Entry, type Content } from "@artisanstreet/passwords"
  import type { Local } from "@artisanstreet/passwords/session"
  import type { Desk } from "./desk.svelte.ts"
  import { filter, icons, Page, type Kind } from "./navigation.ts"
  import Button from "./ui/button.svelte"
  import Section from "./ui/section.svelte"
  import Row from "./ui/row.svelte"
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
  const entries = $derived.by(() => {
    const all = local.vault.entries
    if (desk.category === "This website") return search(matching(all, desk.website ?? ""), desk.query)
    return search(all.filter(entry =>
      (desk.category === "Trash") === (entry.trashed !== null) &&
      (desk.category !== "Favorites" || entry.favorite) &&
      (!kind || entry.fields.content._tag === kind)
    ), desk.query)
  })
  const add = (kind: Kind = "Login") => desk.go(Page.Form({ kind, id: null }))
  const fill = (entry: Entry, action: "login" | "factor") => desk.handle(Effect.gen(function* () {
    if (!popup || !desk.website) return
    yield* popup.fill(desk.website, entry, action)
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
</script>

{#snippet result(entry: Entry)}
  {@const content = entry.fields.content}
  {@const copy = quick(content)}
  <Row icon={icons[content._tag]} title={entry.fields.title} detail={description(content)} onclick={() => desk.go(Page.Item({id:entry.id}))}>
    {#snippet action()}
      {#if !entry.trashed}
        {#if desk.category === "This website" && content._tag === "Login"}
          {#if content.otp}
            <Button tone="quiet" aria-label="Fill verification code" title="Fill verification code" icon="shield-lock" disabled={desk.busy} onclick={yield* fill(entry, "factor")} />
          {/if}
          <Button tone="horizon" disabled={desk.busy} onclick={yield* fill(entry, "login")}>Fill</Button>
        {:else if copy?.value}
          <Button tone="quiet" icon="copy" title={copy.title} aria-label={copy.title + " for " + entry.fields.title} onclick={yield* desk.copy(copy.value)} />
        {/if}
      {/if}
      <Button tone="quiet" icon="chevron-right" aria-label={"Open " + entry.fields.title} onclick={() => desk.go(Page.Item({ id:entry.id }))} />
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
    {#each entries as entry (entry.id)}
      {@render result(entry)}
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
  {:else if desk.category === "Passkeys"}
    <Row title="No passkeys" detail="Passkeys you create with the Chrome extension appear here." />
  {:else}
    <Row title="No items in this view" />
  {/if}
</Section>
{#if desk.category === "This website" && desk.website && passkeys}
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
  @media (max-width: 720px) { .compact { display: block; } }
</style>
