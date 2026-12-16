<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";

  let { children, label, wide = false, ...rest }: { children?: Snippet; label: string; wide?: boolean } & HTMLButtonAttributes =
    $props();
</script>

<button type="button" class="key kit-outline" data-wide={wide} aria-label={label} {...rest}>
  {#if children}
    {@render children()}
  {:else}
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M18 6l-12 12M6 6l12 12" /></svg>
  {/if}
</button>

<style>
  .key {
    --outline-radius: var(--kit-radius-field);
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    padding: 0;
    color: var(--kit-ink);
    background:
      radial-gradient(70% 110% at 50% 115%, oklch(1 0 0 / 0.07), oklch(1 0 0 / 0) 70%),
      linear-gradient(
        in oklab,
        light-dark(color-mix(in oklab, var(--kit-bg), black 3%), color-mix(in oklab, var(--kit-bg), white 4%)),
        var(--kit-bg) 38%
      );
    border: 0;
    box-shadow: var(--kit-cast-key);
    cursor: pointer;
  }

  svg {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .key[data-wide="true"] {
    flex: 1;
    width: 100%;
  }

  .key:focus-visible {
    outline: none;
    box-shadow: var(--kit-focus);
  }

  .key:disabled {
    cursor: default;
  }

  @media (prefers-reduced-motion: no-preference) {
    .key:active:enabled {
      transform: translateY(1.5px);
    }
  }
</style>
