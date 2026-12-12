<script lang="ts">
  import "@artisanstreet/ui/default-button.css";
  import "@artisanstreet/ui/secondary-button.css";
  import logo from "../lib/assets/editor.svg";
  import github from "../lib/assets/github.svg";

  const repository = "https://github.com/artisanstreet/editor";
</script>

<svelte:head>
  <title>Artisan Editor | Artisan Street</title>
  <meta name="color-scheme" content="only light" />
  <meta name="description" content="Use Claude Code, Codex and OpenCode in one native app. Switch engines mid-thread and run agents across your computers." />
</svelte:head>

<div class="landing">
  <header>
    <nav aria-label="Main">
      <a href={repository}><img src={github} width="18" height="18" alt="" /> GitHub</a>
      <a href={repository + "/releases"}>Releases</a>
      <a class="secondary-button" href="/auth">Sign in</a>
      <a class="default-button" href={repository + "/releases/download/nightly/Artisan-Editor-x86_64.exe"}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" />
        </svg>
        <span>Download<span class="platform">&nbsp;for Windows</span></span>
      </a>
    </nav>
  </header>
  <main>
    <div class="intro">
      <img class="logo" src={logo} alt="" width="120" height="120" />
      <div>
        <h1>Artisan Editor</h1>
        <p>Claude Code, Codex and OpenCode in one native app. <br />Switch engines without losing the thread.</p>
      </div>
    </div>
    <a class="preview" href="/images/editor/map.png" aria-label="View the Artisan Editor screenshot at full size">
      <img src="/images/editor/map.png" width="1770" height="1215" alt="Artisan Editor showing Claude’s map of the Rust files in the Editor repository" />
    </a>
  </main>
</div>

<style>
  .landing {
    --focus: var(--gray-600);
    width: min(81%, 2080px);
    margin-inline: auto;
    padding-block: clamp(28px, 3.5vw, 88px) 6vw;
  }

  nav, nav a, .intro {
    display: flex;
    align-items: center;
  }

  nav {
    justify-content: flex-end;
    gap: clamp(18px, 2.1vw, 52px);
    font-size: clamp(15px, 0.95vw, 21px);
    font-weight: 500;
    letter-spacing: -0.02em;
  }

  nav a {
    min-height: 44px;
    white-space: nowrap;
    gap: 0.5em;
    text-decoration: none;
    color: inherit;
  }

  nav a:not(.default-button, .secondary-button):hover {text-decoration: underline; text-underline-offset: 4px;}
  a:focus-visible {outline: 3px solid var(--focus); outline-offset: 5px;}

  nav :is(.default-button, .secondary-button) {
    --secondary-button-height: 44px;
    --default-button-height: 44px;
    font-size: inherit;
    padding: 0.72em 1.15em;
    border-radius: 0.65em;
  }

  nav .default-button {
    margin-left: calc(-1 * clamp(6px, 1.2vw, 32px));
  }


  .intro {
    gap: clamp(20px, 1.8vw, 46px);
    margin: clamp(40px, 2.2vw, 56px) 1vw clamp(72px, 6.3vw, 160px);
  }

  .logo {
    width: clamp(92px, 7vw, 176px);
    height: auto;
  }

  h1 {
    font-size: clamp(42px, 3.2vw, 82px);
    font-weight: 550;
    letter-spacing: -0.055em;
    line-height: 1.06;
    margin: 0 0 0.27em;
  }

  p {
    margin: 0;
    color: var(--gray-600);
    font-size: clamp(18px, 1.19vw, 30px);
    letter-spacing: -0.025em;
    line-height: 1.36;
  }

  .preview {
    display: block;
    overflow: hidden;
    border-radius: clamp(10px, 1vw, 22px);
    box-shadow: 0 1px 3px oklch(0 0 0 / 0.18), 0 12px 24px oklch(0.21 0.03 260 / 0.14), 0 36px 80px oklch(0.21 0.03 260 / 0.15);
    cursor: zoom-in;
  }

  .preview img {display: block; width: 100%; height: auto;}

  @media (max-width: 850px) {
    .landing {width: 90%;}
    nav {justify-content: space-between; gap: 8px; font-size: 14px;}
    nav .default-button {margin-left: 0;}
    .platform {display: none;}
    .intro {margin: 64px 0;}
  }

  @media (max-width: 360px) {
    nav {font-size: 13px; gap: 5px;}
  }

  @media (max-width: 600px) {
    .intro {align-items: flex-start; flex-direction: column; gap: 18px; margin: 54px 0 42px;}
    .logo {width: 74px;}
    nav :is(.default-button, .secondary-button) {padding: 0.6em 0.65em;}
    nav a img, nav a svg {display: none;}
    p {max-width: 34ch; text-wrap: pretty;}
    p br {display: none;}
  }
</style>
