<script lang="ts">
  import { Feedback, tone_of } from "../sign-in/view.ts";

  let { feedback, id }: { feedback: Feedback; id: string } = $props();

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

<div class="feedback" data-tone={tone}>
  <div class="inner">
    <p {id} role={tone === "error" ? "alert" : "status"}>{message}</p>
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

  .feedback[data-tone="error"],
  .feedback[data-tone="success"] {
    grid-template-rows: 1fr;
  }

  .inner {
    min-height: 0;
    overflow: hidden;
  }

  p {
    margin: 0;
    padding: 8px;
    font: var(--kit-caption);
    color: var(--tone);
    opacity: 0;
    filter: blur(2px);
    transform: translateY(-4px);
    transition:
      opacity 250ms var(--kit-smooth-out),
      filter 250ms var(--kit-smooth-out),
      transform 250ms var(--kit-smooth-out),
      color 250ms var(--kit-smooth-out);
  }

  .feedback[data-tone="error"] p,
  .feedback[data-tone="success"] p {
    opacity: 1;
    filter: blur(0);
    transform: translateY(0);
  }
</style>
