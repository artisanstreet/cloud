<script lang="ts">
  import github from "../assets/github.svg";

  const id = $props.id();
  const organization = "https://github.com/artisanstreet";
</script>

{#snippet outline(radius: number)}
  <svg class="outline" aria-hidden="true" focusable="false">
    {#each ["rim", "glint"] as layer, index (layer)}
      {@const inset = index + 0.5}
      <rect
        x={inset}
        y={inset}
        width="calc(100% - {2 * inset}px)"
        height="calc(100% - {2 * inset}px)"
        rx={radius - inset}
        stroke="url(#{id}-{layer})"
      />
    {/each}
  </svg>
{/snippet}

<nav aria-label="Main">
  <svg width="0" height="0" aria-hidden="true" focusable="false">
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
  </svg>
  {@render outline(15.4)}
  <div class="row">
    {@render outline(11.4)}
    <a href="{organization}/editor">Editor</a>
    <a href="{organization}/aqua">Aqua</a>
    <a href="{organization}/editor/releases">Releases</a>
    <a class="github" href={organization} aria-label="Artisan Street on GitHub">
      <img src={github} width="18" height="18" alt="" />
      <span>GitHub</span>
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M3 13 13 3M4 3h9v9" />
      </svg>
    </a>
  </div>
</nav>

<style>
  nav {
    position: relative;
    width: min(100%, clamp(450px, 42vw, 850px));
    margin-left: auto;
    padding: 4px;
    border-radius: 15.4px;
    background: var(--white);
    box-shadow: 0 2px 5px -1px oklch(from var(--black) l c h / 0.05),
      0 8px 20px -4px oklch(from var(--black) l c h / 0.07);
  }

  nav > svg {
    position: absolute;
  }

  .outline {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    fill: none;
  }

  .row {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: clamp(64px, 4.5vw, 84px);
    padding-inline: clamp(16px, 2.2vw, 48px);
    border-radius: 11.4px;
    background: oklch(from var(--gray-100) calc(l - 0.012) c h);
    font-size: clamp(16px, 1vw, 21px);
    letter-spacing: -0.02em;
    font-weight: 500;
  }

  a {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5em;
    min-height: 44px;
    min-width: 44px;
    color: var(--ink);
    text-decoration: none;
  }

  a:hover {text-decoration: underline; text-underline-offset: 4px;}
  a:focus-visible {outline: 2px solid var(--focus); outline-offset: 2px; border-radius: var(--radius-sm);}

  .github::before {
    content: "";
    height: 1.35em;
    width: 1px;
    background: var(--line-soft);
    margin-right: clamp(8px, 1.5vw, 32px);
  }

  .github svg {color: var(--gray-600);}

  @media (max-width: 500px) {
    .row {font-size: 15px; padding-inline: 14px; min-height: 56px;}
    .github span, .github svg {display: none;}
  }
</style>
