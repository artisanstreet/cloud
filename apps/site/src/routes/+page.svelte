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
</div>

<style>
  .landing {
    --focus: var(--gray-600);
    background: var(--frame);
    width: min(81%, 2080px);
    margin-inline: auto;
    padding-block: clamp(28px, 3.5vw, 88px) 5vw;
  }

  @media (max-width: 850px) {
    .landing {width: 90%;}
  }
</style>
