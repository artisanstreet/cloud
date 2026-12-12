<script lang="ts">
  import { Effect } from "effect";
  import { onMount } from "svelte";
  import editor_mac from "../lib/assets/editor-mac.webp";
  import { editor_download, windows_x64 } from "../lib/landing/download.ts";
  import Header from "../lib/landing/header.svelte";

  let download = $state(windows_x64);

  onMount(() => {
    void Effect.runPromise(editor_download(navigator)).then((url) => { download = url; });
  });
</script>

<svelte:head>
  <title>Artisan Street</title>
  <meta name="color-scheme" content="only light" />
  <meta name="description" content="Artisan Street builds Artisan Editor, a workspace for coding agents, and Aqua, the native UI framework behind it." />
</svelte:head>

<div class="landing">
  <header><Header /></header>
  <main>
    <div class="intro">
      <h1>Introducing<br />Artisan Editor</h1>
      <p>Our first flagship release makes it fast and easy to build with coding agents. Now generally available.</p>
      <a class="download" href={download}>
        <svg width="14" height="14" viewBox="0 0 21 21" fill="currentColor" aria-hidden="true">
          <path d="M0 0h10v10H0zM11 0h10v10H11zM0 11h10v10H0zM11 11h10v10H11z" />
        </svg>
        Download for Windows
      </a>
      <div class="carving" aria-hidden="true"></div>
    </div>
    <div class="showcase">
      <img
        src={editor_mac}
        alt="Artisan Editor on macOS showing a conversation about fuzzy file search and a Rust code sample"
        width="2480"
        height="1920"
        fetchpriority="high"
      />
    </div>
  </main>
</div>

<style>
  .landing {
    --focus: var(--gray-600);
    background: var(--frame);
    width: min(81%, 2080px);
    margin-inline: auto;
    padding-block: clamp(28px, 3.5vw, 88px) 5vw;
  }

  main {
    --hero-gradient: linear-gradient(var(--sky-blue), var(--sky-dusk) 68%, var(--sky-light));
    --panel-gap: clamp(28px, 5svh, 64px);
    display: grid;
    grid-template-columns: clamp(17rem, 36%, 25rem) minmax(0, 1fr);
    gap: clamp(36px, 5vw, 100px);
    margin-top: var(--panel-gap);
  }

  .showcase {
    align-self: start;
    width: 100%;
    border-radius: 15.4px;
    background: var(--white);
    box-shadow:
      inset 0 0 0 1px oklch(from var(--gray-900) l c h / 0.10),
      0 2px 5px -1px oklch(from var(--black) l c h / 0.05),
      0 8px 20px -4px oklch(from var(--black) l c h / 0.07);
    padding: 4px;
  }

  .showcase img {
    box-sizing: border-box;
    display: block;
    width: 100%;
    height: auto;
    border-radius: 11.4px;
    border: 1px solid var(--line);
  }

  .intro {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    margin-top: calc(clamp(64px, 13svh, 160px) - var(--panel-gap));
    max-width: 25rem;
  }

  .carving {
    container-type: size;
    align-self: stretch;
    flex: 1;
    max-height: 320px;
    margin-block: auto;
  }

  @container (height >= 120px) {
    .carving::after {
      content: "";
      display: block;
      height: 100%;
      background: url("../lib/assets/carving.webp") left center / auto 80% no-repeat;
    }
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
        background: var(--hero-gradient) 0 0 / 100% 1lh;
        background-clip: text;
        color: transparent;
      }
    }
  }

  p {
    margin: 1.125rem 0 0;
    color: var(--gray-600);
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
    border: 1px solid var(--sky-indigo);
    border-radius: 9px;
    background: var(--hero-gradient);
    box-shadow:
      inset 0 0 0 1px oklch(from var(--white) l c h / 0.5),
      inset 0 2px 4px oklch(from var(--white) l c h / 0.24),
      inset 0 -2px 5px oklch(from var(--sky-night) l c h / 0.25),
      var(--shadow-rest);
    color: var(--white);
    font-size: 0.875rem;
    font-weight: 500;
    letter-spacing: -0.015em;
    text-decoration: none;
    text-shadow: 0 1px 2px var(--sky-blue);
  }

  .download:hover {background: linear-gradient(var(--sky-blue), var(--sky-control) 68%, var(--sky-horizon));}
  .download:active {background: linear-gradient(var(--sky-indigo), var(--sky-dusk));}
  .download:focus-visible {outline: 2px solid var(--focus); outline-offset: 3px;}

  @media (max-width: 600px) {
    main {
    --hero-gradient: linear-gradient(var(--sky-blue), var(--sky-dusk) 68%, var(--sky-light));margin-top: 64px;}
    h1 {font-size: 2.125rem;}
  }

  @media (max-width: 850px) {
    .landing {width: 90%;}
    main {grid-template-columns: 1fr; margin-top: 64px;}
    .intro {margin-top: 0;}
  }
</style>
