<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";

  let { children, tone = "horizon", ...rest }: { children: Snippet; tone?: "horizon" | "secondary" } & HTMLButtonAttributes =
    $props();
</script>

<button class="kit-outline" data-tone={tone} {...rest}>
  <span class="face" aria-hidden="true"></span>
  {@render children()}
</button>

<style>
  button {
    --outline-radius: var(--kit-radius-button);
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    width: 100%;
    height: 36px;
    padding: 0 14px 1px;
    color: var(--kit-ink);
    font: var(--kit-button-label);
    letter-spacing: inherit;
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

  [data-tone="horizon"] {
    color: white;
    box-shadow: var(--kit-rest), var(--kit-press);
  }

  [data-tone="horizon"] .face {
    opacity: 1;
  }

  [data-tone="horizon"]:hover:enabled {
    opacity: 0.96;
  }

  button:disabled {
    opacity: 0.5;
    cursor: default;
  }

  [data-tone="secondary"]:disabled {
    color: var(--kit-ink-dim);
  }

  button:focus-visible {
    outline: none;
    box-shadow: var(--kit-focus);
  }

  @media (prefers-reduced-motion: no-preference) {
    button:active:enabled {
      transform: translateY(1.5px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    button,
    .face {
      transition: none;
    }
  }
</style>
