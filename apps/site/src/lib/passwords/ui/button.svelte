<script lang="ts">
  import type { Snippet } from "svelte"
  import type { HTMLButtonAttributes } from "svelte/elements"
  import Icon from "./icon.svelte"
  let { tone = "secondary", icon, children, ...attributes }: HTMLButtonAttributes & {
    tone?: "horizon" | "secondary" | "danger" | "quiet"
    icon?: string
    children?: Snippet
  } = $props()
</script>

<button type="button" class={tone} class:square={!children} {...attributes}>
  {#if icon}<Icon name={icon} />{/if}
  {@render children?.()}
</button>

<style>
  button {
    display: inline-flex;
    flex: none;
    position: relative;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 0 14px;
    min-height: 36px;
    color: var(--ink);
    font: 500 14px/1 var(--font-sans);
    border-radius: 6px;
    box-shadow: var(--rest);
    background: radial-gradient(ellipse 70% 110% at 50% 115%, color-mix(in oklch, var(--bg), var(--ink) 7%), var(--bg) 70%);
    white-space: nowrap;
  }
  .secondary {
    border: 1px solid var(--control-border);
  }
  .secondary:enabled:hover {
    border-color: var(--control-border-strong);
    background: radial-gradient(ellipse 70% 110% at 50% 115%, color-mix(in oklch, var(--bg), var(--ink) 11%), var(--raised) 75%);
  }
  .horizon, .danger { background: var(--polar-face); color: var(--white); box-shadow: var(--cast-press); }
  .danger {
    background: radial-gradient(ellipse 130% 140% at 50% 125%, oklch(.86 .07 20), oklch(.68 .16 22) 25%, oklch(.52 .18 25) 58%, oklch(.38 .14 26) 92%);
  }
  :is(.horizon, .danger):hover:enabled { box-shadow: var(--cast-lift); }
  .quiet { background: none; box-shadow: none; color: var(--secondary); padding-inline: 12px; }
  .quiet:hover:enabled { color: var(--ink); background-color: var(--hover-fill); }
  .square { width: 36px; padding: 0; }
  button:active:enabled { transform: translateY(1.5px); }
  button:disabled { cursor: default; color: var(--secondary); }
  :is(.horizon, .danger):disabled { color: var(--white); filter: grayscale(1); }
  @media (pointer: coarse) {
    button { min-height: 44px; }
    .square { width: 44px; }
  }
  @media (forced-colors: active) {
    button {
      border: 1px solid ButtonText;
    }
    button:disabled {
      border-color: GrayText;
      color: GrayText;
    }
    :is(.horizon, .danger):disabled {
      color: GrayText;
      filter: none;
    }
    button:focus-visible {
      outline: 2px solid Highlight;
      outline-offset: 2px;
    }
  }
</style>
