<script lang="ts">
  import type { Snippet } from "svelte"
  import Outline from "../../landing/outline.svelte"
  import Icon from "./icon.svelte"
  let { label, children, search = false, hidden = false }: { label: string; children: Snippet; search?: boolean; hidden?: boolean } = $props()
</script>

<label class:search>
  <span class:visually-hidden={search || hidden}>{label}</span>
  <span class="well">
    {#if search}<Icon name="search" size={15} />{/if}
    {@render children()}
    <Outline responsive radius={search ? 6 : 9} />
  </span>
</label>

<style>
  label { display: flex; flex-direction: column; flex: 1; gap: 6px; min-width: 0; font: 500 13.12px/20px var(--font-sans); color: var(--secondary); }
  .well { display: flex; align-items: center; min-width: 0; min-height: 36px; position: relative; background: var(--well); border-radius: 9px; box-shadow: var(--inset); }
  .search .well { background: var(--bg); padding-left: 11px; border-radius: 6px; box-shadow: var(--rest); }
  .search .well :global(input) { padding-left: 4px; font-size: 14px; }
  .well:focus-within { outline: 2px solid var(--focus); outline-offset: 2px; }
  .well :global(:is(input, textarea, select)) {
    min-width: 0; width: 100%; border: 0; padding: 8px 12px; font: 400 15px/20px var(--font-sans);
    color: var(--ink); background: transparent; outline: none; border-radius: inherit;
  }
  .well :global(textarea) { resize: vertical; min-height: 84px; }
  .well :global(:is(input, textarea)::placeholder) { color: var(--secondary); }
  .well :global(select) { cursor: pointer; }
  .well :global(option) { color: var(--ink); background: var(--bg); }
  @media (pointer: coarse) { .well :global(:is(input, textarea, select)) { font-size: 16px; min-height: 44px; } }
</style>
