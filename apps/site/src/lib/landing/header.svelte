<script lang="ts">
  import { Spring, prefersReducedMotion } from "svelte/motion";
  import { silhouette } from "./silhouette.ts";
  import github from "../assets/github.svg";

  const id = $props.id();
  const organization = "https://github.com/artisanstreet";
  const editor = organization + "/editor";
  const aqua = organization + "/aqua";
  const ser = organization + "/svelte-effect-runtime";
  const menus = {
    Products: [
      { heading: "Products", links: [
        ["Artisan Editor", "Work with Claude Code, Codex and OpenCode in one app.", editor],
        ["Artisan Passwords", "Coming soon"],
        ["Artisan Mail", "Coming soon"],
      ] },
      { heading: "Developer tools", links: [
        ["Aqua", "Build native interfaces in Rust with GPU rendering.", aqua],
        ["SER", "Svelte Effect Runtime brings Effect to Svelte applications.", ser],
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
    Pricing: [
      { heading: "Artisan Street", links: [
        ["Free plan", "Includes 10 GiB of relay traffic each month for connections to your machines."],
      ] },
      { heading: "Coding agents", links: [
        ["Your subscriptions", "Use your existing plans. Your providers bill you directly for their services."],
      ] },
      { heading: "Aqua", links: [
        ["Open source", "Use Aqua under the BSD 3-Clause license.", aqua + "/blob/master/LICENSE"],
      ] },
    ],
  } as const;
  type Menu = keyof typeof menus;
  const names = Object.keys(menus) as Menu[];
  let navigation: HTMLElement;
  let active = $state<Menu | null>(null);
  let pinned = $state(false);

  let width = $state(0);
  let bar = $state(52);
  let heights = $state({ Products: 0, Docs: 0, Pricing: 0 });
  let origin = $state(0.16);
  const target = $derived(active ? heights[active] : 0);
  const front = Spring.of(() => target, { stiffness: 0.11, damping: 0.57 });
  const tail = Spring.of(() => target, { stiffness: 0.052, damping: 0.49 });
  const anchor = Spring.of(() => origin, { stiffness: 0.1, damping: 0.54 });
  const reduced = $derived(prefersReducedMotion.current);
  const depth = $derived(reduced ? target : Math.max(0, front.current));
  const trailing = $derived(reduced ? target : tail.current);
  const crest = $derived(reduced ? origin : anchor.current);
  const reveal = $derived(Math.max(depth * 0.35, Math.min(depth, trailing)));
  const path = (inset: number) => silhouette(width, bar, depth, trailing, crest, inset);

  function select(name: Menu) {
    const trigger = navigation.querySelector<HTMLButtonElement>(`[aria-controls="${id}-${name}"]`)!;
    origin = Math.min(0.5, (trigger.offsetLeft + trigger.offsetWidth / 2) / width);
    active = name;
  }

  function close() {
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

<nav aria-label="Main" bind:this={navigation} bind:clientWidth={width} bind:clientHeight={bar} onpointerleave={(event) => { if (event.pointerType === "mouse" && !pinned) close(); }}>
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
  {#if width}
    <svg class="shell" width={width} height={bar + depth + 36} aria-hidden="true">
      <path fill="var(--bg)" d={path(0)} />
      <path fill="none" stroke="url(#{id}-rim)" d={path(0.5)} />
      <path fill="none" stroke="url(#{id}-glint)" d={path(1.5)} />
    </svg>
  {/if}
  <div class="row">
    {@render outline(11.4)}
    {#each names as name (name)}
      <button type="button" aria-expanded={active === name} aria-controls="{id}-{name}"
        onfocus={() => { if (active !== name) close(); }}
        onpointerenter={(event) => preview(event, name)} onclick={() => toggle(name)}>
        {name}
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
          <path d="m1.5 4 4.5 4.5L10.5 4" />
        </svg>
      </button>
      <div class="dropdown" id="{id}-{name}" inert={active !== name} class:open={active === name}
        bind:offsetHeight={heights[name]}>
        <div class="columns" style:--reveal="{reveal}px">
          {#each menus[name] as group (group.heading)}
            <section>
              <h2>{group.heading}</h2>
              {#each group.links as link (link[0])}
                {@const [title, description, href] = link}
                {#if href}
                  <a href={href} onclick={close}>{title}<span>{description}</span></a>
                {:else}
                  <p>{title}<span>{description}</span></p>
                {/if}
              {/each}
            </section>
          {/each}
        </div>
      </div>
    {/each}
    <div class="social" role="group" aria-label="Social links" onpointerenter={close}>
      <a onfocus={close} href="https://x.com/artisan_street" aria-label="Artisan Street on X">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M18.9 2H22l-7.8 8.9L23.4 22h-7.2l-5.7-7.45L4 22H.9l8.17-9.34L.25 2h7.38l5.15 6.8L18.9 2Zm-1.1 18h1.74L6.69 3.9H4.83L17.8 20Z" />
        </svg>
      </a>
      <a onfocus={close} href={organization} aria-label="Artisan Street on GitHub">
        <img src={github} width="20" height="20" alt="" />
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

  .shell {
    inset: 0 auto auto 0;
    z-index: -1;
    pointer-events: none;
    overflow: visible;
    filter: drop-shadow(0 2px 2px oklch(from var(--black) l c h / 0.05))
      drop-shadow(0 8px 8px oklch(from var(--black) l c h / 0.07));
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
    display: flex;
    align-items: center;
    gap: clamp(16px, 2.2vw, 48px);
    padding-inline: clamp(16px, 1.6vw, 36px) 10px;
    min-height: clamp(44px, 3.1vw, 56px);
    border-radius: 11.4px;
    background: oklch(from var(--gray-100) calc(l - 0.012) c h);
    font-size: clamp(16px, 1vw, 20px);
    letter-spacing: -0.02em;
    font-weight: 500;
  }

  .row > .outline {inset: 4px; width: calc(100% - 8px); height: calc(100% - 8px);}
  .social, .social a, button {display: flex; align-items: center; justify-content: center;}
  .social {margin-left: auto;}
  .social a {width: 44px; height: 44px; color: var(--ink);}

  button {
    gap: 0.45em;
    min-height: 44px;
    font: inherit;
    letter-spacing: inherit;
    color: var(--gray-600);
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
    padding-inline: 12px;
    visibility: hidden;
    opacity: 0;
  }

  .dropdown.open {
    visibility: visible;
    opacity: 1;
  }

  @media (prefers-reduced-motion: no-preference) {
    .dropdown {
      transition: opacity 100ms, visibility 100ms;
    }
    .dropdown.open {
      transition: opacity 180ms 55ms;
    }
    .dropdown:not(.open) .columns {transform: translateY(-12px);}
    .columns {transition: transform 320ms var(--ease-smooth-out);}
  }

  .columns {
    clip-path: inset(0 0 max(0px, calc(100% - var(--reveal))));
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
    padding-bottom: 0.7em;
    border-bottom: 1px solid var(--line);
  }

  section a, p {display: block; margin: 1.15em 0 0; line-height: 1.35;}
  section a {color: var(--link);}
  section a:hover {text-decoration: underline; text-underline-offset: 3px;}
  section span {display: block; color: var(--gray-600); font-weight: 400; margin-top: 0.25em; font-size: 0.95em;}

  @media (max-width: 720px) {
    .columns {grid-template-columns: 1fr;}
    section {padding: 16px;}
    section a, p {margin-top: 12px;}
    .row {gap: 14px; font-size: 15px; padding-inline: 12px 4px;}
    .social a {width: 36px;}
  }

  @media (max-width: 410px) {
    .row {gap: 9px; font-size: 14px; padding-inline: 8px 2px;}
    button {gap: 3px;}
    button svg {width: 9px;}
    .social a {width: 29px;}
  }
</style>
