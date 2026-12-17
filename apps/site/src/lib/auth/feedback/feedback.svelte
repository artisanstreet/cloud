<script lang="ts">
  import { Feedback, tone_of } from "../sign-in/view.ts";

  let { feedback, id }: { feedback: Feedback; id: string } = $props();

  const tone = $derived(tone_of(feedback));
  const active_message = $derived(
    Feedback.$match(feedback, {
      None: () => "",
      Error: ({ message }) => message,
      Success: ({ message }) => message,
    }),
  );

  let exiting_message = $state("");
  let last_message = "";
  const visual_message = $derived(active_message || exiting_message);

  const prefers_reduced_motion = (): boolean =>
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  $effect(() => {
    if (active_message !== "") {
      last_message = active_message;
      exiting_message = "";
      return;
    }

    if (last_message === "") return;

    if (prefers_reduced_motion()) {
      last_message = "";
      exiting_message = "";
      return;
    }

    exiting_message = last_message;
  });

  const handle_transition_end = (event: TransitionEvent) => {
    if (
      event.target === event.currentTarget &&
      event.propertyName === "grid-template-rows" &&
      tone === "none"
    ) {
      last_message = "";
      exiting_message = "";
    }
  };
</script>

<div class="feedback" data-tone={tone} ontransitionend={handle_transition_end}>
  <p {id} class="visually-hidden" role={tone === "error" ? "alert" : "status"}>{active_message}</p>
  <div class="inner">
    <p class="visual" aria-hidden="true">{visual_message}</p>
  </div>
</div>

<style>
  .feedback {
    position: relative;
    --tone: transparent;
    display: grid;
    grid-template-rows: 0fr;
    transition: grid-template-rows var(--duration-fast) var(--ease-smooth-out);
  }

  .feedback[data-tone="error"] {
    --tone: oklch(0.66 0.2 22);
  }

  .feedback[data-tone="success"] {
    --tone: oklch(0.74 0.17 152);
  }

  .feedback[data-tone="error"],
  .feedback[data-tone="success"] {
    grid-template-rows: 1fr;
  }

  .inner {
    min-height: 0;
    overflow: hidden;
  }

  .visual {
    margin: 0;
    padding-top: var(--sp-2);
    font-size: 0.75rem;
    line-height: 1.125rem;
    color: color-mix(in oklch, var(--tone) 85%, var(--ink));
    opacity: 0;
    filter: blur(2px);
    transform: translateY(-4px);
    transition:
      opacity var(--revert-dur) ease-out,
      filter var(--revert-dur) ease-out,
      transform var(--duration-fast) var(--ease-smooth-out),
      color var(--revert-dur) ease-out;
  }

  .feedback[data-tone="error"] .visual,
  .feedback[data-tone="success"] .visual {
    opacity: 1;
    filter: blur(0);
    transform: translateY(0);
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }

  @media (prefers-reduced-motion: reduce) {
    .feedback,
    .visual {
      transition: none;
    }
  }
</style>
