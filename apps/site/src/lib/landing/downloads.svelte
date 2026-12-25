<script lang="ts">
  import { VITE_EDITOR_ORIGIN } from "$app/env/public";
  import artisan_neo from "@artisanstreet/ui/fonts/artisan-neo/variable.woff2";
  import "./editor.css";
  import Outline from "./outline.svelte";
  import Header from "./header.svelte";
  import PlatformIcon from "./platform-icon.svelte";
  import type { LandingData } from "./data.ts";
  import { builds, detected_build, install_command, releases, windows_server } from "./download.ts";
  import { remember_theme } from "./theme.ts";

  let { data }: { data: LandingData } = $props();
  let dark = $derived(data.dark);
  const detected = $derived(detected_build(data.download));

  function toggle_theme() {
    dark = !dark;
    remember_theme(dark);
  }
</script>

<svelte:head>
  <link rel="preload" href={artisan_neo} as="font" type="font/woff2" crossorigin="anonymous" />
  <title>Download Artisan Editor | Artisan Street</title>
  <meta name="color-scheme" content={dark ? "dark" : "only light"} />
  <meta name="description" content="Download Artisan Editor for Windows, Mac and Linux, install it on a server, or open it in your browser." />
</svelte:head>

<div class={["landing", "downloads", { dark }]}>
  <header><Header {dark} {toggle_theme} /></header>
  <main id="main-content" tabindex="-1">
    <div class="lead">
      <h1>Download Artisan Editor</h1>
      <p>Artisan Editor is in beta. Choose the build for your computer, or open the Editor in your browser.</p>
      {#if detected}
        <a class="primary" href={detected.href} title={detected.title}>
          <PlatformIcon icon={detected.icon} />
          {detected.label}
          <Outline radius={6.4} />
        </a>
      {/if}
    </div>

    <section class="card" aria-labelledby="builds-heading">
      <Outline radius={18.4} responsive />
      <h2 id="builds-heading">Desktop</h2>
      <ul>
        {#each builds as build (build.system)}
          <li class="row">
            <div class="about">
              <h3><PlatformIcon icon={build.icon} /> {build.system}</h3>
              <p>{build.needs} {build.steps}</p>
              {#if build.command}
                <pre><code>{build.command}</code></pre>
              {/if}
            </div>
            <a class="get" href={build.href} aria-label={build.label}>Download</a>
          </li>
        {/each}
      </ul>
    </section>

    <section class="card" aria-labelledby="server-heading">
      <Outline radius={18.4} responsive />
      <h2 id="server-heading">Servers and computers without a screen</h2>
      <ul>
        <li class="row">
          <div class="about">
            <h3>Windows</h3>
            <p>
              Download <code>ae</code> for x86-64-v3 processors. In the download folder, run this in
              PowerShell to install Forge without the desktop app.
            </p>
            <pre><code>{windows_server.command}</code></pre>
          </div>
          <a class="get" href={windows_server.href} aria-label="Download ae for Windows">Download</a>
        </li>
        <li class="row">
          <div class="about">
            <h3>Linux and Mac</h3>
            <p>
              For Linux on x86-64-v3 processors and Macs with Apple silicon. Run this in a terminal to
              install <code>ae</code> and set up Artisan on this computer.
            </p>
            <pre><code>{install_command}</code></pre>
          </div>
        </li>
      </ul>
    </section>

    <section class="card" aria-labelledby="browser-heading">
      <Outline radius={18.4} responsive />
      <h2 id="browser-heading">In your browser</h2>
      <div class="row">
        <div class="about">
          <h3>Artisan Editor on the web</h3>
          <p>Nothing to install. Sign in and work on the computers you have set up with Artisan, from any device.</p>
        </div>
        <a class="get" href={VITE_EDITOR_ORIGIN}>Open</a>
      </div>
    </section>

    <section class="note" aria-labelledby="unsupported-heading">
      <h2 id="unsupported-heading">Not supported</h2>
      <p>
        There are no builds for Intel Macs, Linux on ARM or Windows on ARM. On those computers you can use the Editor in
        your browser.
      </p>
      <p><a href={releases}>Release notes and older versions on GitHub</a></p>
    </section>
  </main>
</div>

<style>
  .downloads {
    background: var(--frame);
    width: min(81%, 2080px);
    margin-inline: auto;
    padding-block: min(3.5vw, 7dvh, 88px) 4rem;
    min-height: 100dvh;
    color: var(--ink);
  }

  main {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1.25rem;
    max-width: 44rem;
    margin: clamp(28px, 5svh, 64px) auto 0;
  }

  .lead {margin-bottom: 0.75rem;}

  h1 {
    margin: 0;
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

  .lead p {
    margin: 1.125rem 0 0;
    color: var(--secondary);
    font-size: 1rem;
    line-height: 1.5;
    text-wrap: pretty;
  }

  .primary {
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

  .primary:hover {box-shadow: var(--cast-lift);}
  .primary:active {box-shadow: var(--cast-press);}

  .card {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
    padding: 4px;
    border-radius: 18.4px;
    background: var(--bg);
    box-shadow: var(--cast-float);
  }

  h2 {
    margin: 0;
    padding: 0.75rem 1rem 0.5rem;
    color: var(--secondary);
    font-size: 0.875rem;
    font-weight: 500;
  }

  ul {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 1rem;
    border-radius: 14.4px;
    background: var(--inner);
  }

  .about {min-width: 0;}

  h3 {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin: 0;
    font-size: 1rem;
    font-weight: 500;
  }

  .about p {
    margin: 0.375rem 0 0;
    color: var(--secondary);
    font-size: 0.875rem;
    line-height: 1.5;
    text-wrap: pretty;
  }

  code {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
  }

  pre {
    margin: 0.625rem 0 0;
    padding: 0.625rem 0.75rem;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    border-radius: 6.4px;
    background: var(--bg);
    color: var(--ink);
    user-select: all;
  }

  .get {
    flex: none;
    padding: 0.5rem 0.875rem;
    border-radius: 6.4px;
    background: var(--bg);
    box-shadow: var(--cast-press);
    color: var(--ink);
    font-size: 0.875rem;
    font-weight: 500;
    text-decoration: none;
  }

  .get:hover {box-shadow: var(--cast-lift);}

  .note {padding: 0.5rem 1rem 0;}
  .note h2 {padding: 0;}

  .note p {
    margin: 0.375rem 0 0;
    color: var(--secondary);
    font-size: 0.875rem;
    line-height: 1.5;
  }

  .note a {color: var(--link);}

  :is(.primary, .get, .note a):focus-visible {outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 6px;}

  @media (max-width: 850px) {
    .downloads {width: 90%;}
  }

  @media (max-width: 600px) {
    h1 {font-size: 2.125rem;}
    .row {flex-direction: column; align-items: stretch;}
    .get {text-align: center;}
  }
</style>
