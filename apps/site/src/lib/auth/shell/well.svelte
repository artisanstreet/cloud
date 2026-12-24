<script lang="ts">
  import type { Snippet } from "svelte";

  let { children }: { children: Snippet } = $props();
</script>

<p>{@render children()}</p>

<style>
  p {
    margin: 0;
    padding: 8px;
    color: var(--kit-muted);
    font: var(--kit-caption);
    background: var(--kit-well);
    border-radius: var(--kit-radius-field);
    box-shadow: var(--kit-sunken);
  }

  p :global(a),
  p :global(a:visited),
  p :global(button) {
    padding: 0;
    color: var(--kit-link);
    font: inherit;
    letter-spacing: inherit;
    text-decoration: none;
    background: none;
    border: 0;
    cursor: pointer;
    -webkit-text-fill-color: currentColor;
  }

  p :global(:is(a, button):is(:hover, :focus-visible)) {
    text-decoration: underline;
  }
</style>
