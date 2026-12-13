<script lang="ts">

  let { dark, toggle_theme }: { dark: boolean; toggle_theme: () => void } = $props();
  const id = $props.id();
  const organization = "https://github.com/artisanstreet";
  const editor = organization + "/editor";
  const aqua = organization + "/aqua";
  const ser = organization + "/svelte-effect-runtime";
  const menus = {
    Products: [
      { heading: "Apps", links: [
        ["Artisan Editor", "One place for all your robot friends", editor],
        ["Artisan Passwords", "Coming soon"],
        ["Artisan Mail", "Coming soon"],
      ] },
      { heading: "Libraries", links: [
        ["Aqua", "Performant GUI framework for both the computer and the web", aqua],
        ["SER", "Effect Runtime for Svelte", ser],
      ] },
    ],
    Docs: [
      { heading: "Artisan Editor", links: [
        ["Overview", "Learn how engines, projects and machines work together.", editor + "#readme"],
        ["Operations", "Manage the Editor and the ae command line.", editor + "/blob/master/docs/operations.md"],
      ] },
      { heading: "Aqua", links: [
        ["Getting started", "Build a counter with signals and native controls.", aqua + "#readme"],
        ["Multiple windows", "See how to open and manage app windows.", aqua + "/blob/master/crates/aqua/examples/multi_window.rs"],
      ] },
      { heading: "Development", links: [
        ["Editor releases", "Download the latest builds.", editor + "/releases"],
        ["Build the Editor", "Set up a development environment and run the tests.", editor + "/blob/master/docs/development.md"],
      ] },
    ],
  } as const;
  type Menu = keyof typeof menus;
  const names = Object.keys(menus) as Menu[];
  let navigation: HTMLElement;
  let active = $state<Menu | null>(null);
  let pinned = $state(false);

  let previous = $state<Menu | null>(null);
  let heights = $state({ Products: 0, Docs: 0 });
  const depth = $derived(active ? Math.max(...Object.values(heights)) : 0);

  function select(name: Menu) {
    if (active === name) return;
    previous = active;
    active = name;
  }

  function close() {
    if (!active) return;
    previous = active;
    active = null;
    pinned = false;
  }

  function dismiss(event: Event) {
    if (!event.composedPath().includes(navigation)) close();
  }

  function escape(event: KeyboardEvent) {
    if (active && event.key === "Escape") {
      navigation.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus();
      close();
    }
  }

  function preview(event: PointerEvent, name: Menu) {
    if (event.pointerType === "mouse" && active !== name) {
      select(name);
      pinned = false;
    }
  }

  function toggle(name: Menu) {
    if (active === name && pinned) return close();
    select(name);
    pinned = true;
  }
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

<svelte:window onpointerdown={dismiss} onfocusin={dismiss} onkeydown={escape} />

<nav class:dark aria-label="Main" bind:this={navigation} style:--depth="{depth}px" class:swiping={active !== null && previous !== null} onpointerleave={(event) => { if (event.pointerType === "mouse" && !pinned) close(); }}>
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
  <div class="shell">{@render outline(15.4)}</div>
  <div class="row">
    {@render outline(11.4)}
    <a class="wordmark" href="/" aria-label="Artisan Street home" onfocus={close} onpointerenter={close}></a>
    {#each names as name, index (name)}
      <button type="button" aria-expanded={active === name} aria-controls="{id}-{name}"
        onfocus={() => { if (active !== name) close(); }}
        onpointerenter={(event) => preview(event, name)} onclick={() => toggle(name)}>
        {name}
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
          <path d="m1.5 4 4.5 4.5L10.5 4" />
        </svg>
      </button>
      <div class="dropdown" id="{id}-{name}" inert={active !== name} class:open={active === name}
        class:leaving={previous === name} class:left={active !== null && index < names.indexOf(active)}>
        <div class="columns" bind:offsetHeight={heights[name]}>
          {#each menus[name] as group (group.heading)}
            <section>
              <h2>{group.heading}</h2>
              {#each group.links as link (link[0])}
                {@const [title, description, href] = link}
                {#if href}
                  <a href={href} onclick={close}><span class="title">{title}</span><span>{description}</span></a>
                {:else}
                  <p>{title}<span>{description}</span></p>
                {/if}
              {/each}
            </section>
          {/each}
        </div>
      </div>
    {/each}
    <div class="social" role="group" aria-label="Theme and social links" onpointerenter={close}>
      <button type="button" aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} onfocus={close} onclick={toggle_theme}>
        <span class="t-icon-swap" data-state={dark ? "b" : "a"} aria-hidden="true">
          <svg class="t-icon" data-icon="a" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <path d="M20.8 14.1A9.3 9.3 0 0 1 9.9 3.2a9.2 9.2 0 1 0 10.9 10.9Z" />
          </svg>
          <svg class="t-icon" data-icon="b" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <circle cx="12" cy="12" r="5" />
            <path d="M12 1.5V4m0 16v2.5M1.5 12H4m16 0h2.5M4.6 4.6l1.8 1.8m11.2 11.2 1.8 1.8M4.6 19.4l1.8-1.8M17.6 6.4l1.8-1.8" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
          </svg>
        </span>
      </button>
      <a onfocus={close} href="https://x.com/artisan_street" aria-label="Artisan Street on X">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M18.9 2H22l-7.8 8.9L23.4 22h-7.2l-5.7-7.45L4 22H.9l8.17-9.34L.25 2h7.38l5.15 6.8L18.9 2Zm-1.1 18h1.74L6.69 3.9H4.83L17.8 20Z" />
        </svg>
      </a>
      <a onfocus={close} href={organization} aria-label="Artisan Street on GitHub">
        <span class="github" aria-hidden="true"></span>
      </a>
    </div>
  </div>
</nav>


<style>
  nav {
    position: relative;
    z-index: 1;
    padding: 4px;
    border-radius: 15.4px;
  }

  .dark .row {background: var(--bg-raised);}
  .dark .outline {opacity: 0.15;}

  .shell {
    position: absolute;
    inset: 0 0 auto;
    height: calc(100% + var(--depth));
    border-radius: inherit;
    background: var(--bg);
    z-index: -1;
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

  .wordmark {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
  }

  .wordmark::before {
    content: "";
    height: clamp(32px, 2.3vw, 42px);
    aspect-ratio: 311 / 512;
    background: var(--ink);
    mask: url("../assets/wordmark.svg") center / contain no-repeat;
  }

  .row {
    display: grid;
    grid-template-columns: 1fr repeat(2, auto) 1fr;
    align-items: center;
    gap: clamp(16px, 2.2vw, 48px);
    padding-inline: 10px;
    min-height: clamp(44px, 3.1vw, 56px);
    border-radius: 11.4px;
    background: oklch(from var(--gray-100) calc(l - 0.012) c h);
    font-size: 0.875rem;
    letter-spacing: -0.02em;
    font-weight: 500;
  }

  .row > .outline {inset: 4px; width: calc(100% - 8px); height: calc(100% - 8px);}
  .social, .social a, button {display: flex; align-items: center; justify-content: center;}
  .social {justify-self: end;}
  .social > :is(a, button) {width: 44px; height: 44px; color: var(--secondary);}
  .social > :is(a, button):hover {color: var(--ink);}
  .github {
    width: 16px;
    height: 16px;
    background: currentColor;
    mask: url("../assets/github.svg") center / contain no-repeat;
  }

  button {
    gap: 0.45em;
    min-height: 44px;
    font: inherit;
    letter-spacing: inherit;
    color: var(--secondary);
    cursor: pointer;
    background: none;
    padding: 0;
    border: 0;
  }

  button:hover, button[aria-expanded="true"] {color: var(--ink);}
  button[aria-expanded="true"] svg {transform: rotate(180deg);}
  a {text-decoration: none;}
  a:hover {color: var(--link);}
  :is(a, button):focus-visible {outline: 2px solid var(--focus); outline-offset: 1px; border-radius: var(--radius-sm);}

  .dropdown {
    position: absolute;
    inset: 100% 0 auto;
    height: var(--depth);
    overflow: clip;
    visibility: hidden;
  }

  .dropdown.open {visibility: visible;}

  @media (prefers-reduced-motion: no-preference) {
    .shell, .dropdown {transition: height var(--page-slide-dur) var(--ease-smooth-out);}
    .dropdown.leaving {transition-property: height, visibility;}
    .dropdown.left .columns {translate: -100% 0;}
    .dropdown:not(.open, .left) .columns {translate: 100% 0;}
    nav:not(.swiping) .leaving .columns {translate: 0;}
    .swiping :is(.open, .leaving) .columns {
      transition: translate var(--page-slide-dur) var(--ease-smooth-out);
    }
  }

  .columns {
    padding-inline: 12px;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(30%, 1fr));
    overflow: auto;
    max-height: min(75dvh, calc(100dvh - 140px));
    overscroll-behavior: contain;
  }

  section {padding: clamp(20px, 2vw, 40px);}

  h2 {
    margin: 0;
    font: inherit;
  }

  h2::after {
    content: "";
    display: block;
    margin-top: 0.7em;
    height: 2px;
    background: linear-gradient(var(--rule-shade) 50%, var(--rule-light) 50%);
  }

  section a, p {display: block; margin: 1.15em 0 0; line-height: 1.35;}
  section a {color: var(--sky-accent);}

  @media (forced-colors: none) {
    .title {
      background: var(--sky-link-gradient);
      background-clip: text;
      -webkit-text-fill-color: transparent;
    }
  }
  section a:hover .title {text-decoration: underline; text-underline-offset: 3px;}
  section span:last-child {display: block; color: var(--secondary); font-weight: 400; margin-top: 0.25em; font-size: 0.8125rem;}

  @media (max-width: 720px) {
    .columns {grid-template-columns: 1fr;}
    section {padding: 16px;}
    section a, p {margin-top: 12px;}
    .row {gap: 14px; padding-inline: 4px;}
    .social > :is(a, button) {width: 36px;}
  }

  @media (max-width: 410px) {
    .row {gap: 9px; padding-inline: 2px;}
    button {gap: 3px;}
    .row > button svg {width: 9px;}
  }

  @media (max-width: 460px) {
    .row {column-gap: 8px;}
    .wordmark {width: 32px;}
    .social > :is(a, button) {width: 28px;}
  }

  @media (max-width: 380px) {
    .row > button svg {display: none;}
    .social > :is(a, button) {width: 25px;}
  }

  .t-icon-swap {
    position: relative;
    display: inline-grid;
  }
  .t-icon-swap .t-icon {
    grid-area: 1 / 1;
    transition:
      opacity   var(--icon-swap-dur) var(--icon-swap-ease),
      filter    var(--icon-swap-dur) var(--icon-swap-ease),
      transform var(--icon-swap-dur) var(--icon-swap-ease);
    will-change: opacity, filter, transform;
  }
  .t-icon-swap[data-state="a"] .t-icon[data-icon="a"],
  .t-icon-swap[data-state="b"] .t-icon[data-icon="b"] {
    opacity: 1;
    filter: blur(0);
    transform: scale(1);
  }
  .t-icon-swap[data-state="a"] .t-icon[data-icon="b"],
  .t-icon-swap[data-state="b"] .t-icon[data-icon="a"] {
    opacity: 0;
    filter: blur(var(--icon-swap-blur));
    transform: scale(var(--icon-swap-start-scale));
  }

  @media (prefers-reduced-motion: reduce) {
    .t-icon-swap .t-icon { transition: none !important; }
  }
</style>
