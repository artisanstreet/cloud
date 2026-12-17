<script lang="ts">
  let { id, text, open }: { id: string; text: string; open: boolean } = $props();
</script>

<div class="hint kit-outline" {id} role="tooltip" data-open={open}>{text}</div>

<style>
  .hint {
    --outline-radius: var(--kit-radius-panel);
    position: absolute;
    bottom: calc(100% + 8px);
    right: 0;
    z-index: 3;
    min-width: 100%;
    width: max-content;
    padding: 8px;
    color: var(--kit-ink);
    font: var(--kit-caption);
    background: linear-gradient(
      in oklab,
      light-dark(color-mix(in oklab, var(--kit-bg), black 3%), color-mix(in oklab, var(--kit-bg), white 4%)),
      var(--kit-bg) 38%
    );
    box-shadow: var(--kit-overlay);
    opacity: 0;
    transform: scale(0.98);
    transform-origin: 50% 100%;
    pointer-events: none;
    transition:
      opacity 50ms ease-out,
      transform 50ms ease-out;
  }

  .hint[data-open="true"] {
    opacity: 1;
    transform: none;
    transition-duration: 150ms;
    transition-delay: 80ms;
  }

  @media (prefers-reduced-motion: reduce) {
    .hint {
      transition: none;
    }
  }
</style>
