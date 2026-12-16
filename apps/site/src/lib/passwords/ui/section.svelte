<script lang="ts">
  import type { Snippet } from "svelte"
  import Outline from "../../landing/outline.svelte"
  let { title, actions, children }: { title?: string; actions?: Snippet; children: Snippet } = $props()
</script>

<section>
  {#if title || actions}
    <div class="head">
      <h2 tabindex="-1">{title ?? ""}</h2>
      {#if actions}<div class="controls">{@render actions()}</div>{/if}
    </div>
  {/if}
  <div class="block">
    <div class="rows">{@render children()}</div>
    <Outline responsive radius={9} />
  </div>
</section>

<style>
  section { display: grid; gap: 10px; min-width: 0; grid-template-columns: minmax(0, 1fr); }
  .head { display: flex; flex-wrap: wrap; align-items: end; justify-content: space-between; gap: 12px; padding-inline: 2px; }
  h2 { margin: 0; font: 500 15.2px/19px var(--font-sans); overflow-wrap: anywhere; }
  .block { position: relative; border-radius: 9px; background: var(--card); box-shadow: var(--rest); }
  .rows { border-radius: inherit; overflow: clip; }
  .rows > :global(* + *) { box-shadow: inset 0 1px var(--rule-shade), inset 0 2px var(--rule-light); }
</style>
