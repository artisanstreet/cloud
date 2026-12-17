<script lang="ts">
  import type { Snippet } from "svelte";
  import Outline from "./outline.svelte";

  let {
    children,
    surface = "var(--bg)",
    radius = "var(--radius-lg)",
    key = false,
    focus_ring = false,
  }: { children?: Snippet; surface?: string; radius?: string; key?: boolean; focus_ring?: boolean } = $props();
</script>

<div class="card" class:focus-ring-within={focus_ring} data-key={key} style:--card-surface={surface} style:--card-radius={radius}>
  <Outline />
  {@render children?.()}
</div>

<style>
  .card {
    position: relative;
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-radius: var(--card-radius);
    background: var(--card-surface);
    box-shadow: var(--shadow-rest);
  }

  .card[data-key="true"] {
    overflow: hidden;
    box-shadow: var(--shadow-press);
    transition:
      transform var(--duration-quick) var(--ease-smooth-out),
      box-shadow var(--duration-quick) var(--ease-smooth-out);
  }

  .card[data-key="true"]:has(:global(:active:enabled)) {
    transform: translateY(1.5px);
    box-shadow: none;
    transition-duration: var(--duration-micro);
    transition-timing-function: ease-out;
  }
</style>
