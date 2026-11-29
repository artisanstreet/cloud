<script lang="ts">
  type Device = "laptop" | "terminal" | "server" | "cloud";

  interface Props {
    readonly columns?: number;
    readonly rows?: number;
    readonly pitch?: number;
  }

  let { columns = 8, rows = 5, pitch = 96 }: Props = $props();

  const kinds: readonly Device[] = ["laptop", "terminal", "server", "cloud"];
  const icon = 30;

  const nodes = $derived(
    Array.from({ length: columns * rows }, (_, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      return {
        key: index,
        kind: kinds[(column * 3 + row * 5 + ((column * row) % 3)) % kinds.length],
        x: column * pitch + (row % 2 === 0 ? 0 : pitch / 2),
        y: row * pitch * 0.8,
        lit: (column * 7 + row * 11) % 9 === 0,
      };
    }),
  );

  const links = $derived(
    nodes.flatMap((node) => {
      const right = nodes.find((other) => other.y === node.y && other.x === node.x + pitch);
      const below = nodes.find((other) => other.y === node.y + pitch * 0.8 && Math.abs(other.x - node.x) === pitch / 2);
      return [right, below].flatMap((other, side) =>
        other ? [{ key: `${node.key}-${side}`, from: node, to: other, live: (node.key + side) % 5 === 0 }] : [],
      );
    }),
  );

  const width = $derived(columns * pitch + pitch / 2);
  const height = $derived(rows * pitch * 0.8);
</script>

<svg class="device-field" viewBox="{-icon} {-icon} {width + icon} {height + icon}" aria-hidden="true">
  <defs>
    <linearGradient id="device-field-ink" x1="0" y1="0" x2="0" y2="24" gradientUnits="userSpaceOnUse">
      <stop offset="0.15" stop-color="#ffffff" />
      <stop offset="0.8" stop-color="#a9c8e6" />
    </linearGradient>
  </defs>
  {#each links as link (link.key)}
    <line class="link" x1={link.from.x} y1={link.from.y} x2={link.to.x} y2={link.to.y} />
    {#if link.live}
      <line class="packet" x1={link.from.x} y1={link.from.y} x2={link.to.x} y2={link.to.y} pathLength="1" style:--delay="{(link.from.key % 7) * 0.6}s" />
    {/if}
  {/each}
  {#each nodes as node (node.key)}
    <g class="node" data-lit={node.lit} transform="translate({node.x - icon / 2} {node.y - icon / 2}) scale({icon / 24})">
      <rect class="pad" x="-2" y="-2" width="28" height="28" rx="6" />
      {#if node.kind === "laptop"}
        <rect x="4" y="5.5" width="16" height="10.5" rx="1.5" />
        <path d="M2 19h20" />
      {:else if node.kind === "terminal"}
        <rect x="3" y="4" width="18" height="16" rx="2.2" />
        <path d="M7.5 10l3 2.5-3 2.5M12.5 15.5h4" />
      {:else if node.kind === "server"}
        <rect x="4" y="3.5" width="16" height="7" rx="1.5" />
        <rect x="4" y="13.5" width="16" height="7" rx="1.5" />
        <path d="M7.5 7h.01M7.5 17h.01M11 7h5.5M11 17h5.5" />
      {:else}
        <path d="M7 18.5h10.5a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.4 9.6 4.45 4.45 0 0 0 7 18.5z" />
      {/if}
    </g>
  {/each}
</svg>

<style>
  .device-field {
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
  }

  .link {
    stroke: rgba(205, 225, 255, var(--field-link, 0.14));
    stroke-width: 1;
    stroke-dasharray: 2 5;
  }

  .packet {
    stroke: #ffffff;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-dasharray: 0.06 1;
    stroke-dashoffset: 0.06;
    filter: drop-shadow(0 0 3px rgba(190, 220, 255, 0.9));
    animation: packet-run 4.2s linear var(--delay) infinite;
  }

  .node {
    fill: none;
    stroke: url(#device-field-ink);
    stroke-width: 1.3;
    stroke-linecap: round;
    stroke-linejoin: round;
    opacity: var(--field-rest, 0.22);
  }

  .node .pad {
    stroke: none;
    fill: rgba(10, 20, 50, 0.35);
  }

  .node[data-lit="true"] {
    opacity: var(--field-lit, 0.75);
  }

  @keyframes packet-run {
    from { stroke-dashoffset: 0.06; }
    to { stroke-dashoffset: -1; }
  }

  @media (prefers-reduced-motion: reduce) {
    .packet { animation: none; opacity: 0; }
  }
</style>
