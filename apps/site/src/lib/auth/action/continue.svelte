<script lang="ts">
  import { untrack } from "svelte";
  import type { MouseEventHandler } from "svelte/elements";

  const id = $props.id();

  let {
    busy = false,
    empty = false,
    back_label = "Back",
    onstop,
  }: {
    busy?: boolean;
    empty?: boolean;
    back_label?: string;
    onstop?: MouseEventHandler<HTMLButtonElement> | undefined;
  } = $props();

  type Pointer = "away" | "over" | "resting";

  let pointer: Pointer = $state("away");
  let focused = $state(false);

  const stoppable = $derived(onstop !== undefined && (busy ? pointer !== "resting" : empty && pointer === "over"));
  const glyph = $derived(
    stoppable && (pointer === "over" || (busy && focused)) ? "stop" : busy ? "waiting" : "arrow",
  );

  $effect(() => {
    if (busy && untrack(() => pointer) === "over") pointer = "resting";
  });
</script>

<button
  class="continue"
  type={stoppable ? "button" : "submit"}
  disabled={busy && !stoppable}
  data-stoppable={stoppable}
  data-glyph={glyph}
  aria-busy={busy}
  aria-label={stoppable ? (busy ? "Cancel" : back_label) : "Continue"}
  onclick={stoppable ? onstop : undefined}
  onpointerenter={(event) => (pointer = event.pointerType === "mouse" ? "over" : "away")}
  onpointerleave={() => (pointer = "away")}
  onfocus={(event) => (focused = event.currentTarget.matches(":focus-visible"))}
  onblur={() => (focused = false)}
>
  <svg class="face" viewBox="0 0 53 49" aria-hidden="true" focusable="false">
    <defs>
      <clipPath id="{id}-clip">
        <path d="M0 0H45A8 8 0 0 1 53 8V37A8 8 0 0 1 45 45H0A8 8 0 0 0 8 37V8A8 8 0 0 0 0 0Z" />
      </clipPath>
      <linearGradient id="{id}-rim" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="45">
        <stop offset="0" stop-color="oklch(0.2214 0.0814 267.91)" />
        <stop offset="1" stop-color="oklch(0.1727 0.0635 267.91)" />
      </linearGradient>
      <linearGradient id="{id}-highlight" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="45">
        <stop offset="0" stop-color="color-mix(in oklch, oklch(0.339 0.1106 266.41), oklch(0.9369 0.031 252.69) 28%)" />
        <stop offset="1" stop-color="oklch(0.339 0.1106 266.41)" />
      </linearGradient>
      <radialGradient
        id="{id}-horizon"
        gradientUnits="userSpaceOnUse"
        cx="25.5"
        cy="53.25"
        r="66.3"
        gradientTransform="translate(25.5 53.25) scale(1 0.866) translate(-25.5 -53.25)"
      >
        <stop offset="0" stop-color="oklch(0.8824 0.0368 248.24)" />
        <stop offset="0.25" stop-color="oklch(0.6765 0.0862 251.28)" />
        <stop offset="0.58" stop-color="oklch(0.4695 0.1143 260.44)" />
        <stop offset="0.92" stop-color="oklch(0.339 0.1106 266.41)" />
      </radialGradient>
    </defs>
    <path d="M0 0H45A8 8 0 0 1 53 8V37A8 8 0 0 1 45 45H0A8 8 0 0 0 8 37V8A8 8 0 0 0 0 0Z" fill="url(#{id}-rim)" />
    <g clip-path="url(#{id}-clip)">
      <path d="M0 1H45A7 7 0 0 1 52 8V37A7 7 0 0 1 45 44H0Z" fill="url(#{id}-highlight)" />
      <path d="M0 2H45A6 6 0 0 1 51 8V37A6 6 0 0 1 45 43H0Z" fill="url(#{id}-horizon)" />
    </g>
  </svg>
  <svg class="glyph" data-shown={glyph === "arrow"} viewBox="0 0 30 30" aria-hidden="true" focusable="false">
    <path d="M6.5 15.5H23.5M18.5 10.5l5 5-5 5" />
  </svg>
  <svg class="glyph" data-shown={glyph === "waiting"} viewBox="0 0 30 30" aria-hidden="true" focusable="false">
    <g class="spinner">
      <circle cx="15" cy="15" r="8.5" stroke-opacity="0.18" />
      <path d="M15 6.5a8.5 8.5 0 0 1 8.5 8.5" />
    </g>
  </svg>
  <svg class="glyph stop" data-shown={glyph === "stop"} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M18 6l-12 12M6 6l12 12" />
  </svg>
</button>

<style>
  .continue {
    position: relative;
    display: grid;
    flex: none;
    place-items: center;
    width: 36px;
    height: 36px;
    padding: 0;
    background: none;
    border: 0;
    border-radius: var(--kit-radius-field);
    cursor: pointer;
  }

  .continue:disabled {
    cursor: progress;
  }

  .continue:focus-visible {
    outline: none;
    box-shadow: var(--kit-focus);
  }

  .face {
    position: absolute;
    top: 0;
    right: 0;
    width: 42.4px;
    height: 39.2px;
    filter: drop-shadow(0 1.5px 0.75px oklch(0 0 0 / 0.3));
    pointer-events: none;
  }

  .glyph {
    position: relative;
    grid-area: 1 / 1;
    width: 24px;
    height: 24px;
    fill: none;
    stroke: white;
    stroke-width: 3;
    stroke-linecap: round;
    stroke-linejoin: round;
    opacity: 0;
    filter: blur(2px);
    transform: scale(0.25);
    transition:
      opacity 250ms ease-in-out,
      filter 250ms ease-in-out,
      transform 250ms ease-in-out;
  }

  .glyph[data-shown="true"] {
    opacity: 1;
    filter: blur(0);
    transform: none;
  }

  .stop {
    width: 16px;
    height: 16px;
    stroke-width: 2;
  }

  .spinner {
    transform-origin: 15px 15px;
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .glyph {
      transition: none;
    }

    .spinner {
      animation: none;
    }
  }
</style>
