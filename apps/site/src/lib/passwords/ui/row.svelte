<script lang="ts">
  import type { Snippet } from "svelte"
  import Icon from "./icon.svelte"
  let { title, detail, icon, onclick, action, children, expanded, controls, pressed }: {
    title: string
    detail?: string
    icon?: string
    onclick?: () => void
    action?: Snippet
    children?: Snippet
    expanded?: boolean
    controls?: string
    pressed?: boolean
  } = $props()
</script>

{#snippet content()}
  {#if icon}<Icon name={icon} size={18} />{/if}
  <span class="text">
    <span class="label">{title}</span>
    {#if detail}<span class="detail">{detail}</span>{/if}
    {@render children?.()}
  </span>
{/snippet}

<div class="row">
  {#if onclick}
    <button
      type="button"
      class="summary"
      aria-expanded={expanded}
      aria-controls={controls}
      aria-pressed={pressed}
      {onclick}
    >
      {@render content()}
      {#if !action}<Icon name="chevron-right" />{/if}
    </button>
  {:else}
    <div class="summary">{@render content()}</div>
  {/if}
  {#if action}<div class="controls">{@render action()}</div>{/if}
</div>

<style>
  .row { display: flex; align-items: center; justify-content: space-between; padding-inline: 20px; min-height: 64px; gap: 24px; flex-wrap: wrap; }
  .row:has(button.summary:hover) { background: var(--hover-fill); }
  .summary { display: flex; gap: 12px; align-items: center; padding-block: 12px; flex: 1 1 0; min-width: 0; text-align: left; color: var(--secondary); }
  button.summary { min-height: 64px; }
  button.summary:focus-visible { outline-offset: -2px; }
  .text { display: flex; flex: 1; flex-direction: column; min-width: 0; gap: 2px; color: var(--ink); overflow-wrap: anywhere; }
  .label { font: 400 15px/20px var(--font-sans); }
  .detail { font: 400 13.44px/19px var(--font-sans); color: var(--secondary); }
  .row > .controls { padding-block: 10px; max-width: 100%; }
  @media (max-width: 720px) {
    .row { padding-inline: 14px; gap: 0 8px; }
    .row > .controls { gap: 4px; }
    .summary { flex-basis: 118px; gap: 8px; }
  }
</style>
