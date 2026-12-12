<script lang="ts">
  import Header from "../lib/landing/header.svelte";
</script>

<svelte:head>
  <title>Artisan Street</title>
  <meta name="color-scheme" content="only light" />
  <meta name="description" content="Artisan Street builds Artisan Editor, a workspace for coding agents, and Aqua, the native UI framework behind it." />
</svelte:head>

<div class="landing">
  <header><Header /></header>
  <main>
    <h1>Introducing<br />Artisan Editor</h1>
    <p>Our first flagship release makes it fast and easy to build with coding agents. Now generally available.</p>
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
    margin-top: clamp(64px, 13svh, 160px);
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

  p {
    margin: 1.125rem 0 0;
    color: var(--gray-600);
    font-size: 1rem;
    line-height: 1.5;
    letter-spacing: -0.015em;
    text-wrap: pretty;
  }

  @media (max-width: 600px) {
    main {margin-top: 64px;}
    h1 {font-size: 2.125rem;}
  }

  @media (max-width: 850px) {
    .landing {width: 90%;}
  }
</style>
