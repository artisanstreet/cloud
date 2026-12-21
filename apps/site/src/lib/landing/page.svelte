<script lang="ts">
  import { Effect } from "effect";
  import artisan_neo from "@artisanstreet/ui/fonts/artisan-neo/variable.woff2";
  import "./editor.css";
  import tux from "../assets/tux.png";
  import Outline from "./outline.svelte";
  import Header from "./header.svelte";
  import Showcase from "./showcase.svelte";
  import type { Snippet } from "svelte";
  import type { LandingData } from "./data.ts";

  let { data, children }: { data: LandingData; children?: Snippet } = $props();
  let dark = $derived(data.dark);

  function toggle_theme() {
    dark = !dark;
    Effect.runSync(Effect.ignore(Effect.try(() => {
      document.cookie = `landing_theme=${dark ? "dark" : "light"}; Path=/; Max-Age=31536000; SameSite=Lax`;
    })));
  }
</script>

<svelte:head>
  <link rel="preload" href={artisan_neo} as="font" type="font/woff2" crossorigin="anonymous" />
  <title>Artisan Street</title>
  <meta name="color-scheme" content={dark ? "dark" : "only light"} />
  <meta name="description" content="Artisan Street builds Artisan Editor, a workspace for coding agents, and Aqua, the native UI framework behind it." />
</svelte:head>

<div class="landing" class:dark>
  <header><Header {dark} {toggle_theme} /></header>
  <main id="main-content" tabindex="-1">
    <div class="intro">
      <h1>Introducing<br />Artisan Editor</h1>
      <p>Our first flagship release makes it fast and easy to build with coding agents. Now available for beta testing.</p>
      <a class="download" href={data.download.href} title={data.download.title}>
        {#if data.download.icon === "windows"}
          <svg width="14" height="14" viewBox="0 0 21 21" fill="currentColor" aria-hidden="true">
            <path d="M0 0h10v10H0zM11 0h10v10H11zM0 11h10v10H0zM11 11h10v10H11z" />
          </svg>
        {:else if data.download.icon === "tux"}
          <img src={tux} width="18" height="18" alt="" />
        {:else if data.download.icon === "apple"}
          <span class="apple-icon" aria-hidden="true"></span>
        {:else}
          <span class="download-icon" aria-hidden="true"></span>
        {/if}
        {data.download.label}
        <Outline radius={6.4} />
      </a>
      {@render children?.()}
    </div>
    <div class="showcase">
      <div class="preview">
        <Showcase {dark} />
        <Outline radius={18.4} />
      </div>
    </div>
  </main>
</div>

<style>
  .landing {
    background: var(--frame);
    width: min(81%, 2080px);
    margin-inline: auto;
    box-sizing: border-box;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    height: 100dvh;
    padding-block: min(3.5vw, 7dvh, 88px) min(4dvh, 56px);
  }

  main {
    --panel-gap: clamp(28px, 5svh, 64px);
    --intro-width: clamp(17rem, 36cqw, 25rem);
    --column-gap: clamp(36px, 5vw, 100px);
    --card-height: min(100cqh, (100cqw - var(--intro-width) - var(--column-gap) - 8px) / 1.5 + 8px);
    container-type: size;
    display: grid;
    grid-template-columns: clamp(17rem, 36%, 25rem) minmax(0, 1fr);
    gap: var(--column-gap);
    margin-top: var(--panel-gap);
  }

  .showcase {
    container-type: size;
    display: grid;
    place-items: start end;
    grid-template-columns: minmax(0, 1fr);
  }

  .preview {
    position: relative;
    width: min(100%, 150cqh - 4px);
    padding: 4px;
    border-radius: 18.4px;
    background: var(--bg);
    box-shadow: var(--cast-float);
  }

  .intro {
    display: flex;
    flex-direction: column;
    align-items: start;
    height: var(--card-height);
    max-width: 25rem;
  }

  .intro::before {
    content: "";
    flex: 0 1 calc(clamp(64px, 13svh, 160px) - var(--panel-gap));
  }

  .intro > :global(*) {
    flex-shrink: 0;
  }

  h1 {
    margin: 0;
    color: var(--ink);
    font-size: 2.75rem;
    line-height: 1.08;
    font-weight: 500;
  }

  @supports (background-clip: text) and (height: 1lh) {
    @media (forced-colors: none) {
      h1 {
        background: var(--sky-link-gradient) 0 0 / 100% 1lh;
        background-clip: text;
        color: transparent;
      }
    }
  }

  p {
    margin: 1.125rem 0 0;
    color: var(--secondary);
    font-size: 1rem;
    line-height: 1.5;
    text-wrap: pretty;
  }

  .download {
    display: inline-flex;
    align-items: center;
    gap: 0.625rem;
    margin-top: 1.5rem;
    padding: 0.625rem 1rem;
    min-height: 42px;
    position: relative;
    border-radius: 6.4px;
    background: var(--polar-face);
    box-shadow: var(--cast-press);
    color: var(--white);
    font-size: 0.875rem;
    font-weight: 500;
    text-decoration: none;
  }

  .download img {object-fit: contain;}

  .apple-icon,
  .download-icon {
    width: 18px;
    height: 18px;
    background: currentColor;
  }

  .apple-icon {
    mask: url("../assets/apple.svg") center / contain no-repeat;
  }

  .download-icon {
    mask: url("../assets/tabler/download.svg") center / contain no-repeat;
  }

  .download:hover {box-shadow: var(--cast-lift);}
  .download:active {box-shadow: var(--cast-press);}
  .download:focus-visible {outline: 2px solid var(--focus); outline-offset: 2px;}

  @media (max-width: 850px) and (min-height: 501px), (max-width: 600px) {
    .landing {width: 90%;}
    main {
      grid-template-columns: 1fr;
      grid-template-rows: auto minmax(0, 1fr);
      margin-top: min(7dvh, 64px);
      gap: min(5dvh, 36px);
    }
    .intro {display: block; height: auto;}
    .showcase {justify-items: center;}
  }

  @media (max-width: 600px) {
    h1 {font-size: 2.125rem;}
  }

  @media (max-height: 500px) {
    main {margin-top: 12px; gap: 16px;}
    .intro {display: block; height: auto;}
    h1 {font-size: 1.75rem;}
    p, .download {margin-top: 10px;}
  }
</style>
