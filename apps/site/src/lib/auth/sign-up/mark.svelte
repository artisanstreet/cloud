<script lang="ts">
  import { fade } from "svelte/transition";

  let { state }: { state: "none" | "working" | "done" } = $props();
</script>

<span class="mark" data-state={state} aria-hidden="true">
  {#if state === "working"}
    <svg class="spinner" viewBox="0 0 24 24" transition:fade={{ duration: 150 }}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4a8 8 0 0 1 8 8" />
    </svg>
  {/if}
  <svg class="check" viewBox="0 0 24 24"><path d="M5 12l5 5l10 -10" pathLength="1" /></svg>
</span>

<style>
  .mark {
    display: grid;
    place-items: center;
    width: 1rem;
    height: 1rem;
    pointer-events: none;
  }

  svg {
    grid-area: 1 / 1;
    width: 100%;
    height: 100%;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .spinner {
    color: var(--ink-dim);
    animation: spin 0.8s linear infinite;
  }

  .spinner circle {
    opacity: 0.2;
  }

  .check {
    color: oklch(0.74 0.17 152);
    opacity: 0;
    transform: scale(0.6);
    transition:
      opacity var(--duration-quick) ease-out,
      transform var(--duration-fast) var(--ease-smooth-out);
  }

  .check path {
    stroke-dasharray: 1;
    stroke-dashoffset: 1;
    transition: stroke-dashoffset 350ms var(--ease-smooth-out);
  }

  [data-state="done"] .check {
    opacity: 1;
    transform: scale(1);
  }

  [data-state="done"] .check path {
    stroke-dashoffset: 0;
    transition-delay: var(--duration-micro);
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .check,
    .check path {
      transition: none;
    }
  }
</style>
