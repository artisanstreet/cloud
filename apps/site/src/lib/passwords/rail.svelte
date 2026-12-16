<script lang="ts">
  import type { Desk } from "./desk.svelte.ts"
  import { categories, sections, Page, type Category } from "./navigation.ts"
  import { focus_after } from "./focus.svelte.ts"
  import Button from "./ui/button.svelte"
  import Icon from "./ui/icon.svelte"
  import Field from "./ui/field.svelte"

  let { desk, id, onclose }: { desk: Desk; id?: string; onclose?: () => void } = $props()
  const search = (value: string) => {
    desk.query = value
    desk.category = "All items"
    desk.page = Page.List()
    desk.message = ""
  }
  const close = () => {
    if (onclose) onclose()
    else desk.menu = false
  }
  const show_results = () => {
    if (!desk.menu) return
    desk.menu = false
    void focus_after(() => document.querySelector<HTMLElement>(".passwords .frame .content"))
  }
</script>

{#snippet category(name: Category, icon: string)}
  <button type="button" class="nav" aria-current={desk.page._tag === "List" && desk.category === name ? "page" : undefined}
    onclick={() => desk.list(name)}>
    <Icon name={icon} />{name}
  </button>
{/snippet}

<div class="rail" {id}>
  <div class="rail-head">
    <div class="brand">
      <h1>Passwords</h1>
      {#if desk.menu}
        <Button tone="quiet" icon="x" aria-label="Close navigation" onclick={close} />
      {/if}
      <Button icon="folder-plus" tone="quiet" aria-label="New vault" title="New vault" onclick={() => desk.go(Page.NewVault())} />
    </div>
    <Field label="Search passwords" search>
      <input type="search" aria-label="Search passwords" autocomplete="off" spellcheck="false" placeholder="Search passwords…" value={desk.query} oninput={event => search(event.currentTarget.value)} onkeydown={event => { if (event.key === "Enter") show_results() }} />
    </Field>
  </div>
  <nav aria-label="Passwords">
    {#if desk.platform.popup}{@render category("This website", "world")}{/if}
    {#each categories as [name, icon] (name)}
      {@render category(name, icon)}
    {/each}
    {#if desk.menu && desk.query}<Button tone="horizon" onclick={show_results}>See results</Button>{/if}
    <div class="group">
      {#each sections as [name, icon] (name)}
        <button type="button" class="nav" onclick={() => desk.go(Page.Section({ name }))} aria-current={desk.page._tag === "Section" && desk.page.name === name ? "page" : undefined}>
          <Icon name={icon} />{name}
        </button>
      {/each}
    </div>
  </nav>
</div>

<style>
  .rail { display: flex; flex-direction: column; gap: 12px; padding: 6px 12px 6px 0; min-width: 0; min-height: 0; }
  .rail-head { display: flex; flex-direction: column; gap: 12px; padding-left: 16px; }
  .brand { padding-left: 10px; display: flex; align-items: center; justify-content: space-between; min-height: 38px; }
  nav { overflow-y: auto; padding-left: 16px; scrollbar-width: thin; }
  .nav { font: 400 15px/20px var(--font-sans); width: 100%; min-height: 38px; display: flex; align-items: center; gap: 10px; padding-inline: 10px; border-radius: 6px; }
  .nav :global(.glyph) { color: var(--secondary); }
  .nav:is(:hover, :focus-visible) { background: var(--hover-fill); outline-offset: -2px; }
  .group { margin-top: 12px; padding-top: 12px; box-shadow: inset 0 1px var(--rule-shade), inset 0 2px var(--rule-light); }
  @media (pointer: coarse) { .nav { min-height: 44px; } }
</style>
