<script lang="ts">
  import type { Snippet } from "svelte";

  let { children, kind, invalid = false }: { children?: Snippet; kind: "card" | "inset" | "field"; invalid?: boolean } =
    $props();
</script>

<div class="surface kit-outline" data-kind={kind} data-invalid={invalid}>
  {@render children?.()}
</div>

<style>
  .surface {
    display: flex;
    flex-direction: column;
    min-width: 0;
    background: linear-gradient(
      in oklab,
      light-dark(color-mix(in oklab, var(--base), black 3%), color-mix(in oklab, var(--base), white 4%)),
      var(--base) 38%
    );
  }

  .surface[data-kind="card"] {
    --base: var(--kit-bg);
    --outline-radius: var(--kit-radius-shell);
    padding: 8px;
    box-shadow: var(--kit-cast-rest);
  }

  .surface[data-kind="inset"] {
    --base: var(--kit-inner);
    --outline-radius: var(--kit-radius-panel);
    padding: 6px;
    box-shadow: var(--kit-cast-rest);
  }

  .surface[data-kind="field"] {
    --base: var(--kit-bg);
    --outline-radius: var(--kit-radius-field);
    box-shadow: var(--kit-cast-key);
  }

  @media (prefers-contrast: more) {
    .surface {
      background: var(--base);
    }
  }
</style>
