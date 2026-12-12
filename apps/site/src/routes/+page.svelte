<script lang="ts">
  import "@artisanstreet/ui/secondary-button.css";
  import github from "../lib/assets/github.svg";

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
  <header>
    <nav aria-label="Main">
      <a href="https://github.com/artisanstreet/editor">Editor</a>
      <a href="https://github.com/artisanstreet/aqua">Aqua</a>
      <a href="https://github.com/artisanstreet"><img src={github} width="17" height="17" alt="" />GitHub</a>
      <a class="secondary-button" href="/auth">Sign in</a>
    </nav>
  </header>
  <main>
    <div class="intro">
      <span class="wordmark" aria-hidden="true"></span>
      <div>
        <h1>Artisan Street</h1>
        <p>We build Artisan Editor, a workspace for coding agents, and Aqua, the native UI framework behind it.</p>
      </div>
    </div>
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

  nav, nav a, .intro, .preview {
    display: flex;
    align-items: center;
  }

  nav {
    justify-content: flex-end;
    gap: clamp(24px, 2.6vw, 58px);
    font-size: clamp(15px, 0.95vw, 21px);
    font-weight: 500;
    letter-spacing: -0.02em;
  }

  nav a {
    min-height: 44px;
    gap: 0.5em;
    text-decoration: none;
    color: inherit;
  }

  nav a:not(.secondary-button):hover {text-decoration: underline; text-underline-offset: 4px;}
  a:focus-visible {outline: 3px solid var(--focus); outline-offset: 5px;}

  nav .secondary-button {
    --secondary-button-height: 44px;
    font-size: inherit;
    padding: 0.72em 1.15em;
    border-radius: var(--radius-md);
  }

  .intro {
    gap: clamp(26px, 2.6vw, 64px);
    margin: clamp(40px, 2.2vw, 56px) 1vw clamp(64px, 6.3vw, 160px);
  }

  .wordmark {
    flex: none;
    width: clamp(68px, 4.65vw, 120px);
    aspect-ratio: 311 / 512;
    background: var(--ink);
    mask: url("../lib/assets/wordmark.svg") center / contain no-repeat;
  }

  h1 {
    font-size: clamp(40px, 3.1vw, 78px);
    font-weight: 550;
    letter-spacing: -0.05em;
    line-height: 1.06;
    margin: 0 0 0.28em;
  }

  p {
    margin: 0;
    max-width: 49ch;
    color: var(--gray-600);
    font-size: clamp(18px, 1.19vw, 30px);
    letter-spacing: -0.02em;
    line-height: 1.36;
    text-wrap: balance;
  }

  .preview {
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
    nav {justify-content: space-between; gap: 8px; font-size: 14px;}
    .intro {margin: 60px 0;}
  }

  @media (max-width: 600px) {
    .intro {margin: 52px 0 42px; gap: 20px; align-items: flex-start;}
    .wordmark {width: 16%;}
    h1 {font-size: clamp(28px, 7.5vw, 40px);}
    p {font-size: 16px; text-wrap: pretty;}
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
