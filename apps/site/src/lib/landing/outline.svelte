<script lang="ts">
  const id = $props.id();
  let { radius, inset = 0 }: { radius: number; inset?: number } = $props();
</script>

<svg aria-hidden="true" focusable="false" style:--inset="{inset}px">
  <defs>
    <linearGradient id="{id}-rim" x2="0" y2="1">
      <stop stop-color="var(--rim)" stop-opacity="var(--rim-top)" />
      <stop offset="1" stop-color="var(--rim)" stop-opacity="var(--rim-bottom)" />
    </linearGradient>
    <linearGradient id="{id}-glint" x2="0" y2="1">
      <stop stop-color="var(--white)" stop-opacity="var(--glint-top)" />
      <stop offset="1" stop-color="var(--white)" stop-opacity="var(--glint-bottom)" />
    </linearGradient>
  </defs>
  {#each ["rim", "glint"] as layer, index (layer)}
    {@const offset = index + 0.5}
    <rect
      x={offset}
      y={offset}
      width="calc(100% - {2 * offset}px)"
      height="calc(100% - {2 * offset}px)"
      rx={radius - offset}
      stroke="url(#{id}-{layer})"
    />
  {/each}
</svg>

<style>
  svg {
    position: absolute;
    inset: var(--inset);
    width: calc(100% - 2 * var(--inset));
    height: calc(100% - 2 * var(--inset));
    pointer-events: none;
    fill: none;
  }
</style>
