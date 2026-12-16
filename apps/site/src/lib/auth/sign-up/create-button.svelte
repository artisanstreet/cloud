<script lang="ts">
  import "@artisanstreet/ui/default-button.css";

  let { open, label, working }: { open: boolean; label: string; working: boolean } = $props();
</script>

<button class="create default-button" type="submit" disabled={!open || working} data-open={open} aria-busy={working}>
  <span class="veil" aria-hidden="true"></span>
  <span class="sheen" aria-hidden="true"></span>
  {#key label}
    <span class="label">{label}</span>
  {/key}
</button>

<style>
  .create.default-button {
    --default-button-height: var(--field-height);
    --default-button-radius: var(--field-radius);
    display: flex;
    width: 100%;
    overflow: hidden;
    background-clip: padding-box;
    border-color: color-mix(in oklch, var(--bg), var(--ink) 4%);
    transition:
      transform var(--duration-quick) var(--ease-smooth-out),
      filter var(--duration-quick) var(--ease-smooth-out),
      border-color 400ms var(--ease-smooth-out);
  }

  .create.default-button[data-open="true"] {
    border-color: #0b1640;
  }

  .create.default-button:disabled {
    opacity: 1;
  }

  .veil,
  .sheen {
    position: absolute;
    inset: 0;
    z-index: -1;
    border-radius: inherit;
    pointer-events: none;
  }

  .veil {
    background: radial-gradient(ellipse 70% 110% at 50% 115%, color-mix(in oklch, var(--bg), var(--ink) 7%), var(--bg) 70%);
    box-shadow: inset 0 1px 0 color-mix(in oklch, var(--bg), var(--ink) 12%);
    transition: opacity 400ms var(--ease-smooth-out);
  }

  [data-open="true"] .veil {
    opacity: 0;
  }

  .sheen {
    background: linear-gradient(100deg, transparent 35%, rgb(220 236 255 / 0.45) 50%, transparent 65%);
    transform: translateX(-100%);
  }

  [data-open="true"] .sheen {
    animation: sheen 900ms var(--ease-smooth-out) 120ms;
  }

  .label {
    color: var(--ink-dim);
    animation: label-in var(--duration-fast) var(--ease-smooth-out);
    transition: color 400ms var(--ease-smooth-out);
  }

  [data-open="true"] .label {
    color: oklch(1 0 0);
  }

  @keyframes sheen {
    to {
      transform: translateX(100%);
    }
  }

  @keyframes label-in {
    from {
      opacity: 0;
      filter: blur(2px);
      transform: translateY(4px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .veil,
    .label {
      transition: none;
      animation: none;
    }

    [data-open="true"] .sheen {
      animation: none;
    }
  }
</style>
