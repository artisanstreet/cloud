<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    value,
    length,
    invalid = false,
    start = -1,
    end = -1,
    children,
  }: {
    value: ArrayLike<string>;
    length: number;
    invalid?: boolean;
    start?: number;
    end?: number;
    children?: Snippet;
  } = $props();

  const half = 3;
  const row = half * 2;
  const cells = $derived(Array.from({ length }, (_, index) => index));
</script>

<div class="cells" data-single={length === 1}>
  {@render children?.()}
  {#each cells as index (index)}
    {#if index % row === half}
      <span class="dash" aria-hidden="true">{length === row ? "–" : ""}</span>
    {/if}
    <span
      class="cell kit-outline"
      data-invalid={invalid}
      data-current={start === end && index === Math.min(start, length - 1)}
      data-selected={index >= start && index < end}
      aria-hidden="true">{value[index] ?? ""}</span
    >
  {/each}
</div>

<style>
  .cells {
    position: relative;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr)) 12px repeat(3, minmax(0, 1fr));
    gap: 4px;
    align-items: center;
    text-align: center;
    font: var(--kit-digit);
    letter-spacing: normal;
  }

  .cells[data-single="true"] {
    grid-template-columns: 104px;
    justify-content: center;
  }

  .cell {
    --outline-radius: var(--kit-radius-well);
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
    height: 44px;
    background: var(--kit-well);
    box-shadow: var(--kit-sunken);
  }

  .dash {
    color: var(--kit-ink-dim);
  }

  .cells:focus-within [data-current="true"] {
    box-shadow: var(--kit-sunken), var(--kit-focus);
  }

  .cells:focus-within [data-selected="true"] {
    background: var(--kit-selection);
  }

  @media (forced-colors: active) {
    .cell {
      border: 1px solid ButtonText;
    }

    .cells:focus-within [data-current="true"] {
      outline: 2px solid Highlight;
    }
  }
</style>
