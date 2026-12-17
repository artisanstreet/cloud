<script lang="ts">
  import Outline from "./outline.svelte";

  let { dark, toggle_theme }: { dark: boolean; toggle_theme: () => void } = $props();
</script>

<nav aria-label="Main">
  <Outline radius={18.4} />
  <div class="row">
    <Outline radius={14.4} inset={4} />
    <a class="wordmark" href="/" aria-label="Artisan Street home"></a>
    <div class="social" role="group" aria-label="Theme and social links">
      <button type="button" aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} onclick={toggle_theme}>
        <span class="t-icon-swap" data-state={dark ? "b" : "a"} aria-hidden="true">
          <span class="t-icon" data-icon="a"></span>
          <span class="t-icon" data-icon="b"></span>
        </span>
      </button>
      <a href="https://x.com/artisan_street" aria-label="Artisan Street on X">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M18.9 2H22l-7.8 8.9L23.4 22h-7.2l-5.7-7.45L4 22H.9l8.17-9.34L.25 2h7.38l5.15 6.8L18.9 2Zm-1.1 18h1.74L6.69 3.9H4.83L17.8 20Z" />
        </svg>
      </a>
      <a href="https://github.com/artisanstreet" aria-label="Artisan Street on GitHub">
        <span class="github" aria-hidden="true"></span>
      </a>
    </div>
  </div>
</nav>

<style>
  nav {
    position: relative;
    padding: 4px;
    border-radius: 18.4px;
    background: var(--bg);
    box-shadow: var(--cast-float);
  }

  .wordmark {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
  }

  .wordmark::before {
    content: "";
    height: clamp(32px, 2.3vw, 42px);
    aspect-ratio: 311 / 512;
    background: var(--ink);
    mask: url("../assets/wordmark.svg") center / contain no-repeat;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-inline: 10px;
    min-height: clamp(44px, 3.1vw, 56px);
    border-radius: 14.4px;
    background: var(--inner);
  }

  .social, .social > :is(a, button) {display: flex; align-items: center; justify-content: center;}
  .social > :is(a, button) {width: 44px; height: 44px; color: var(--secondary);}
  .social > :is(a, button):hover {color: var(--ink);}
  .github {
    width: 16px;
    height: 16px;
    background: currentColor;
    mask: url("../assets/github.svg") center / contain no-repeat;
  }

  button {padding: 0; border: 0; background: none; cursor: pointer;}
  :is(a, button):focus-visible {outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 6px;}

  @media (max-width: 720px) {
    .row {padding-inline: 4px;}
    .social > :is(a, button) {width: 36px;}
  }

  .t-icon {
    width: 18px;
    height: 18px;
    background: currentColor;
    mask: url("../assets/tabler/moon.svg") center / contain no-repeat;
  }

  .t-icon[data-icon="b"] {mask-image: url("../assets/tabler/sun.svg");}

  .t-icon-swap {
    position: relative;
    display: inline-grid;
  }
  .t-icon-swap .t-icon {
    grid-area: 1 / 1;
    transition:
      opacity   var(--icon-swap-dur) var(--icon-swap-ease),
      filter    var(--icon-swap-dur) var(--icon-swap-ease),
      transform var(--icon-swap-dur) var(--icon-swap-ease);
    will-change: opacity, filter, transform;
  }
  .t-icon-swap[data-state="a"] .t-icon[data-icon="a"],
  .t-icon-swap[data-state="b"] .t-icon[data-icon="b"] {
    opacity: 1;
    filter: blur(0);
    transform: scale(1);
  }
  .t-icon-swap[data-state="a"] .t-icon[data-icon="b"],
  .t-icon-swap[data-state="b"] .t-icon[data-icon="a"] {
    opacity: 0;
    filter: blur(var(--icon-swap-blur));
    transform: scale(var(--icon-swap-start-scale));
  }

  @media (prefers-reduced-motion: reduce) {
    .t-icon-swap .t-icon { transition: none !important; }
  }
</style>
