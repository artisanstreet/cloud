<script lang="ts">
  import { Effect } from "effect";
  import { onMount } from "svelte";
  import editor_mac from "../lib/assets/editor-mac.webp";
  import { editor_download, windows_x64 } from "../lib/landing/download.ts";
  import "../lib/landing/editor.css";
  import Outline from "../lib/landing/outline.svelte";
  import Header from "../lib/landing/header.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  let dark = $derived(data.dark);

  function toggle_theme() {
    dark = !dark;
    Effect.runSync(Effect.ignore(Effect.try(() => {
      document.cookie = `landing_theme=${dark ? "dark" : "light"}; Path=/; Max-Age=31536000; SameSite=Lax`;
    })));
  }

  let download = $state(windows_x64);

  onMount(() => {
    void Effect.runPromise(editor_download(navigator)).then((url) => { download = url; });
  });
</script>

<svelte:head>
  <title>Artisan Street</title>
  <meta name="color-scheme" content={dark ? "dark" : "only light"} />
  <meta name="description" content="Artisan Street builds Artisan Editor, a workspace for coding agents, and Aqua, the native UI framework behind it." />
</svelte:head>

<div class="landing" class:dark>
  <header><Header {dark} {toggle_theme} /></header>
  <main>
    <div class="intro">
      <h1>Introducing<br />Artisan Editor</h1>
      <p>Our first flagship release makes it fast and easy to build with coding agents. Now generally available.</p>
      <a class="download" href={download}>
        <svg width="14" height="14" viewBox="0 0 21 21" fill="currentColor" aria-hidden="true">
          <path d="M0 0h10v10H0zM11 0h10v10H11zM0 11h10v10H0zM11 11h10v10H11z" />
        </svg>
        Download for Windows
        <Outline radius={6.4} />
      </a>
    </div>
    <div class="showcase">
      <div class="preview">
        <img
          src={editor_mac}
          alt="Artisan Editor on macOS showing a conversation about fuzzy file search and a Rust code sample"
          width="2700"
          height="1800"
          fetchpriority="high"
        />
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
    display: grid;
    grid-template-columns: clamp(17rem, 36%, 25rem) minmax(0, 1fr);
    gap: clamp(36px, 5vw, 100px);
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

  .preview img {
    display: block;
    width: 100%;
    height: auto;
    border-radius: 14.4px;
  }

  .intro {
    margin-top: calc(clamp(64px, 13svh, 160px) - var(--panel-gap));
    max-width: 25rem;
  }

  h1 {
    margin: 0;
    color: var(--ink);
    font-size: 2.75rem;
    line-height: 1.08;
    font-weight: 500;
    letter-spacing: -0.045em;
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
    letter-spacing: -0.015em;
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
    letter-spacing: -0.015em;
    text-decoration: none;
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
    .intro {margin-top: 0;}
    .showcase {justify-items: center;}
  }

  @media (max-width: 600px) {
    h1 {font-size: 2.125rem;}
  }

  @media (max-height: 500px) {
    main {margin-top: 12px; gap: 16px;}
    .intro {margin-top: 0;}
    h1 {font-size: 1.75rem;}
    p, .download {margin-top: 10px;}
  }
</style>
