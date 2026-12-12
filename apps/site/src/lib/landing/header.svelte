<script lang="ts">
  import "@artisanstreet/ui/default-button.css";
  import github from "../assets/github.svg";

  const id = $props.id();
  const tab_width = 198;
  const tab_height = 36;
  const face_height = 42;
  const padding = 4;
  const height = tab_height + face_height + 2 * padding;
  const face_radius = 11.4;
  const radius = face_radius + padding;
  let width = $state(480);

  const silhouette = (right: number, inset: number) => {
    const tab = 10.4 - inset;
    const fillet = 8 + inset;
    const body = radius - inset;
    return [
      `M ${inset} 10.4`,
      `a ${tab} ${tab} 0 0 1 ${tab} ${-tab}`,
      `H ${tab_width - 10.4}`,
      `a ${tab} ${tab} 0 0 1 ${tab} ${tab}`,
      `V ${tab_height - 8}`,
      `a ${fillet} ${fillet} 0 0 0 ${fillet} ${fillet}`,
      `H ${right - radius}`,
      `a ${body} ${body} 0 0 1 ${body} ${body}`,
      `V ${height - radius}`,
      `a ${body} ${body} 0 0 1 ${-body} ${body}`,
      `H ${radius}`,
      `a ${body} ${body} 0 0 1 ${-body} ${-body} Z`,
    ].join(" ");
  };
</script>

<nav aria-label="Main" bind:clientWidth={width} style:--tab-width="{tab_width}px" style:--tab-height="{tab_height}px" style:--padding="{padding}px" style:--face-height="{face_height}px">
  <svg class="surface" aria-hidden="true" width="100%" {height} viewBox="0 0 {width} {height}" preserveAspectRatio="none">
    <defs>
      <linearGradient id="{id}-rim" x2="0" y2="1">
        <stop stop-color="var(--gray-900)" stop-opacity="0.10" />
        <stop offset="1" stop-color="var(--gray-900)" stop-opacity="0.16" />
      </linearGradient>
      <linearGradient id="{id}-glint" x2="0" y2="1">
        <stop stop-color="var(--white)" stop-opacity="0.92" />
        <stop offset="1" stop-color="var(--white)" stop-opacity="0.35" />
      </linearGradient>
    </defs>
    <path d={silhouette(width, 0)} fill="var(--white)" />
    <rect x={padding} y={tab_height + padding} width={width - padding * 2} height={face_height} rx={face_radius} fill="var(--raised)" />
    {#each ["rim", "glint"] as layer, index (layer)}
      {@const inset = index + 0.5}
      <g fill="none" stroke="url(#{id}-{layer})" stroke-width="1">
        <path d={silhouette(width, inset)} />
        <rect x={padding + inset} y={tab_height + padding + inset} width={width - 2 * (padding + inset)} height={face_height - 2 * inset} rx={face_radius - inset} />
      </g>
    {/each}
  </svg>
  <a class="tab" href="https://github.com/artisanstreet" aria-label="Artisan Street on GitHub">
    <img src={github} width="16" height="16" alt="" />
    <span>GitHub <span class="owner">artisanstreet</span></span>
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 13 13 3M4 3h9v9" />
    </svg>
  </a>
  <div class="row">
    <a href="https://github.com/artisanstreet/editor">Editor</a>
    <a href="https://github.com/artisanstreet/aqua">Aqua</a>
    <a class="default-button" href="/auth">Sign in</a>
  </div>
</nav>

<style>
  nav {
    --raised: oklch(from var(--gray-100) calc(l - 0.012) c h);
    --floating: 0 2px 5px -1px oklch(from var(--black) l c h / 0.05),
      0 8px 20px -4px oklch(from var(--black) l c h / 0.07);
    position: relative;
    isolation: isolate;
    width: min(100%, clamp(390px, 42vw, 850px));
    margin-left: auto;
    padding-bottom: var(--padding);
    letter-spacing: -0.015em;
  }

  nav::before, nav::after, .surface {
    position: absolute;
    inset: 0;
    z-index: -1;
    pointer-events: none;
  }

  nav::before, nav::after {
    content: "";
    box-shadow: var(--floating);
    z-index: -2;
  }

  nav::before {
    width: var(--tab-width);
    height: var(--tab-height);
    border-radius: 10.4px 10.4px 0 0;
  }

  nav::after {
    top: var(--tab-height);
    border-radius: 0 15.4px 15.4px 15.4px;
  }

  a, .row {
    display: flex;
    align-items: center;
  }

  a {
    color: inherit;
    text-decoration: none;
    height: 100%;
  }

  a:not(.default-button):hover {text-decoration: underline; text-underline-offset: 3px;}
  a:not(.default-button):focus-visible {outline: 2px solid var(--focus); outline-offset: -2px; border-radius: var(--radius-sm);}

  .tab {
    width: var(--tab-width);
    height: var(--tab-height);
    padding-inline: 12px;
    gap: 8px;
    font-size: 14px;
    white-space: nowrap;
    font-weight: 500;
  }

  .owner, .tab svg {color: var(--gray-600);}
  .tab svg {margin-left: auto;}

  .row {
    height: var(--face-height);
    margin: var(--padding) var(--padding) 0;
    padding-inline: 13px 5px;
    gap: 24px;
    color: var(--gray-600);
  }

  .row .default-button {
    --default-button-height: 32px;
    height: 32px;
    margin-left: auto;
    border-radius: 6.4px;
  }
</style>
