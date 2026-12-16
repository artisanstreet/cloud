<script lang="ts">
  import { Feedback, tone_of } from "../sign-in/view.ts";

  let { feedback, id, attached = true }: { feedback: Feedback; id: string; attached?: boolean } = $props();

  let message = $state("");
  const tone = $derived(tone_of(feedback));

  $effect(() => {
    Feedback.$match(feedback, {
      None: () => {},
      Error: ({ message: next }) => {
        message = next;
      },
      Success: ({ message: next }) => {
        message = next;
      },
    });
  });
</script>

<div class="feedback" data-tone={tone} data-attached={attached}>
  <div class="inner">
    <div class="notice">
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        {#if tone === "error"}
          <path
            d="M12 9v4M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0M12 16h.01"
          />
        {:else}
          <path d="M5 12l5 5l10 -10" />
        {/if}
      </svg>
      <p {id} role={tone === "error" ? "alert" : "status"}>{message}</p>
    </div>
  </div>
</div>

<style>
  .feedback {
    --tone: transparent;
    display: grid;
    grid-template-rows: 0fr;
    transition: grid-template-rows 250ms var(--kit-smooth-out);
  }

  .feedback[data-tone="error"] {
    --tone: var(--kit-danger);
  }

  .feedback[data-tone="success"] {
    --tone: var(--kit-success);
  }

  .feedback:is([data-tone="error"], [data-tone="success"]) {
    grid-template-rows: 1fr;
  }

  .inner {
    min-height: 0;
    overflow: hidden;
  }

  .notice {
    display: flex;
    gap: 8px;
    padding: 12px;
    color: var(--tone);
    background: color-mix(in oklab, var(--tone) 10%, transparent);
    border-radius: var(--kit-radius-panel);
    opacity: 0;
    filter: blur(2px);
    transform: translateY(-4px);
    transition:
      opacity 250ms var(--kit-smooth-out),
      filter 250ms var(--kit-smooth-out),
      transform 250ms var(--kit-smooth-out),
      color 250ms var(--kit-smooth-out),
      background-color 250ms var(--kit-smooth-out);
  }

  .feedback[data-attached="true"] .notice {
    margin-top: 12px;
  }

  .feedback:is([data-tone="error"], [data-tone="success"]) .notice {
    opacity: 1;
    filter: blur(0);
    transform: none;
  }

  svg {
    flex: none;
    width: 16px;
    height: 16px;
    margin: 2px 0;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
    opacity: 0.8;
  }

  p {
    min-width: 0;
    margin: 0;
    font: var(--kit-label);
    overflow-wrap: anywhere;
  }

  @media (prefers-reduced-motion: reduce) {
    .feedback,
    .notice {
      transition: none;
    }
  }
</style>
