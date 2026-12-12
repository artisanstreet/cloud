<script lang="ts">
  import Header from "../lib/landing/header.svelte";

  const windows = [
    { file: "request", title: "Trace a network request" },
    { file: "code", title: "Review the text renderer" },
    { file: "map", title: "Map the Editor codebase" },
    { file: "engine", title: "Compare coding agents" },
    { file: "activity", title: "Explore build activity" },
  ];
</script>

<svelte:head>
  <title>Artisan Street</title>
  <meta name="color-scheme" content="only light" />
  <meta name="description" content="Artisan Street builds Artisan Editor, a workspace for coding agents, and Aqua, the native UI framework behind it." />
</svelte:head>

<div class="landing">
  <header><Header /></header>
  <main>
    <section class="preview" aria-label="Explore Artisan Editor">
      {#each windows as item (item.file)}
        <a href="/images/editor/{item.file}.png" aria-label="View screenshot — {item.title}">
          <img src="/images/editor/{item.file}.png" width="1050" height="975" alt={item.title} />
        </a>
      {/each}
    </section>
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

  a:focus-visible {outline: 3px solid var(--focus); outline-offset: 5px;}

  .preview {
    display: flex;
    align-items: center;
    margin-top: clamp(24px, 3vw, 64px);
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: calc(2 * var(--radius-lg));
    justify-content: center;
    isolation: isolate;
    padding: 7% 0;
  }

  .preview a {
    flex: 0 0 26%;
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-overlay), var(--shadow-rest);
    transform: translateY(var(--offset)) rotate(var(--tilt));
    cursor: zoom-in;
  }

  .preview a + a {margin-left: -10%;}
  .preview a:nth-child(1) {--tilt: -12deg; --offset: 3%;}
  .preview a:nth-child(2) {--tilt: -6deg; --offset: -2%; z-index: 1;}
  .preview a:nth-child(3) {--tilt: 0deg; --offset: -5%; z-index: 2;}
  .preview a:nth-child(4) {--tilt: 6deg; --offset: -2%; z-index: 1;}
  .preview a:nth-child(5) {--tilt: 12deg; --offset: 3%;}
  .preview a:is(:hover, :focus-visible) {z-index: 3;}
  .preview img {display: block; width: 100%; height: auto; border-radius: inherit;}

  @media (max-width: 850px) {
    .landing {width: 90%;}
  }

  @media (max-width: 600px) {
    .preview {flex-wrap: wrap; padding: 12% 0; border-radius: var(--radius-lg);}
    .preview a {flex-basis: 39%; border-radius: var(--radius-sm);}
    .preview a + a {margin-left: -13%;}
    .preview a:nth-child(4) {margin-left: 0; --tilt: -5deg;}
    .preview a:nth-child(n+4) {margin-top: -7%; z-index: 2;}
    .preview a:nth-child(2) {--tilt: 0deg; --offset: -5%; z-index: 1;}
    .preview a:nth-child(3) {--tilt: 12deg; --offset: 3%; z-index: 0;}
    .preview a:nth-child(5) {--tilt: 5deg; --offset: -2%;}
    .preview a:is(:hover, :focus-visible) {z-index: 3;}
  }
</style>
