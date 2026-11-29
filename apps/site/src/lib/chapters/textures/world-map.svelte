<script lang="ts">
  import { land_cells, map_size, place_cell } from "../world/cells.ts";

  const dots = land_cells.map(({ column, row }) => `M${column + 0.5} ${row + 0.5}h0`).join("");

  const home = place_cell(59.9, 10.7);
</script>

<svg class="world-map" viewBox="0 0 {map_size.columns} {map_size.rows}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <path class="land" d={dots} />
  <circle class="home-ring" cx={home.x} cy={home.y} r="1" />
  <circle class="home" cx={home.x} cy={home.y} r="0.85" />
</svg>

<style>
  .world-map {
    display: block;
    width: 100%;
    height: 100%;
  }

  .land {
    fill: none;
    stroke: var(--map-ink, rgba(214, 232, 255, 0.5));
    stroke-width: var(--map-dot, 0.5);
    stroke-linecap: round;
  }

  .home {
    fill: #ffffff;
  }

  .home-ring {
    fill: none;
    stroke: #ffffff;
    stroke-width: 0.25;
    transform-box: fill-box;
    transform-origin: center;
    animation: home-pulse 2.4s ease-out infinite;
  }

  @keyframes home-pulse {
    0% { transform: scale(1); opacity: 0.8; }
    100% { transform: scale(4); opacity: 0; }
  }

  @media (prefers-reduced-motion: reduce) {
    .home-ring { animation: none; opacity: 0; }
  }
</style>
