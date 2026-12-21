<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";
  import Spinner from "../action/spinner.svelte";

  let {
    children,
    tone = "horizon",
    working = false,
    working_text = "",
    disabled = false,
    href,
    ...rest
  }: {
    children: Snippet;
    tone?: "horizon" | "secondary";
    working?: boolean;
    working_text?: string;
    href?: string;
  } & HTMLButtonAttributes = $props();
</script>

<svelte:element
  this={href === undefined ? "button" : "a"}
  class="button kit-outline"
  data-tone={tone}
  data-working={working}
  aria-busy={working}
  disabled={href === undefined ? disabled || working : undefined}
  {href}
  {...rest}
>
  <span class="face" aria-hidden="true"></span>
  <span class="swap" data-shown={!working} aria-hidden={working}>{@render children()}</span>
  {#if working_text}
    <span class="swap" data-side="working" data-shown={working} aria-hidden={!working}>
      <svg viewBox="5 5 20 20" aria-hidden="true" focusable="false"><Spinner /></svg>
      {working_text}
    </span>
  {/if}
</svelte:element>

<style>
  .button {
    --outline-radius: var(--kit-radius-button);
    box-sizing: border-box;
    display: grid;
    place-items: center;
    width: 100%;
    height: 36px;
    padding: 0 14px 1px;
    color: var(--kit-ink);
    font: var(--kit-button-label);
    letter-spacing: inherit;
    text-decoration: none;
    white-space: nowrap;
    background: radial-gradient(
      70% 110% at 50% 115% in srgb,
      color-mix(in oklch, var(--kit-bg), var(--kit-ink) 7%),
      var(--kit-bg) 70%
    );
    border: 0;
    box-shadow:
      inset 0 2px 4px oklch(from var(--kit-tint) l c h / 0.1),
      var(--kit-rest);
    cursor: pointer;
    transition:
      opacity 250ms ease-in-out,
      color 250ms ease-in-out;
  }

  .face {
    position: absolute;
    inset: 0;
    z-index: -1;
    background: radial-gradient(130% 140% at 50% 125% in srgb, var(--kit-horizon));
    border-radius: inherit;
    opacity: 0;
    transition: opacity 250ms ease-in-out;
  }

  .swap {
    display: flex;
    grid-area: 1 / 1;
    align-items: center;
    gap: 8px;
    opacity: 0;
    filter: blur(2px);
    transform: translateY(-4px);
    transition:
      transform 150ms ease-in-out,
      filter 150ms ease-in-out,
      opacity 150ms ease-in-out;
  }

  .swap[data-side="working"] {
    transform: translateY(4px);
  }

  .swap[data-shown="true"] {
    opacity: 1;
    filter: blur(0);
    transform: none;
    transition-delay: 150ms;
  }

  svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 3;
    stroke-linecap: round;
  }

  [data-tone="horizon"] {
    color: white;
    box-shadow: var(--kit-rest), var(--kit-press);
  }

  [data-tone="horizon"] .face {
    opacity: 1;
  }

  [data-tone="horizon"]:hover:not(:disabled) {
    opacity: 0.96;
  }

  .button:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .button[data-working="true"]:disabled {
    opacity: 1;
    cursor: progress;
  }

  [data-tone="secondary"]:disabled {
    color: var(--kit-ink-dim);
  }

  .button:focus-visible {
    outline: none;
    box-shadow: var(--kit-focus);
  }

  @media (prefers-reduced-motion: no-preference) {
    .button:active:not(:disabled) {
      transform: translateY(1.5px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .button,
    .face,
    .swap {
      transition: none;
    }
  }
</style>
