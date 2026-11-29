<script lang="ts">
  import { engines, logo_url } from "../engines.ts";

  interface Props {
    readonly size?: number;
    readonly columns?: number;
    readonly rows?: number;
  }

  let { size = 56, columns = 9, rows = 6 }: Props = $props();

  const tiles = $derived(
    Array.from({ length: columns * rows }, (_, index) => {
      const row = Math.floor(index / columns);
      const engine = engines[(index + row * 2) % engines.length];
      return { key: index, engine, offset: row % 2 === 0 ? 0 : 0.5 };
    }),
  );
</script>

<div class="engine-field" style:--tile="{size}px" style:--columns={columns} aria-hidden="true">
  {#each tiles as tile (tile.key)}
    <span
      class="engine-tile"
      style:--logo={logo_url(tile.engine)}
      style:--logo-mask={tile.engine.mask}
      style:--shift={tile.offset}
      style:--delay="{(tile.key * 0.37) % 7}s"
    ></span>
  {/each}
</div>

<style>
  .engine-field {
    display: grid;
    grid-template-columns: repeat(var(--columns), var(--tile));
    gap: calc(var(--tile) * 0.9);
    transform: rotate(-14deg);
    transform-origin: center;
  }

  .engine-tile {
    width: var(--tile);
    height: var(--tile);
    translate: calc(var(--shift) * var(--tile) * 1.9) 0;
    background: linear-gradient(180deg, #ffffff 15%, #dcecff 45%, #a9c8e6 80%, #8db2d8 100%);
    mask: var(--logo) center / contain no-repeat;
    mask-mode: var(--logo-mask);
    opacity: var(--field-rest, 0.12);
    animation: engine-glint 7s ease-in-out var(--delay) infinite;
  }

  @keyframes engine-glint {
    0%, 80%, 100% { opacity: var(--field-rest, 0.12); }
    90% { opacity: var(--field-peak, 0.4); }
  }

  @media (prefers-reduced-motion: reduce) {
    .engine-tile { animation: none; }
  }
</style>
