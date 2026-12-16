<script lang="ts">
  let {
    href = "#main-content",
    label = "Skip to main content",
  }: { href?: string; label?: string } = $props();

  const handle_click = (event: MouseEvent) => {
    if (!href.startsWith("#")) return;
    const target = document.getElementById(href.slice(1));
    if (!(target instanceof HTMLElement)) return;
    event.preventDefault();
    target.focus({ preventScroll: false });
    target.scrollIntoView({ block: "nearest" });
  };
</script>

<a class="skip-link" {href} onclick={handle_click}>{label}</a>

<style>
  .skip-link,
  .skip-link:visited {
    position: fixed;
    top: var(--sp-3);
    left: var(--sp-3);
    z-index: 1000;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    color: var(--primary-ink);
    background: var(--primary);
    border-radius: var(--radius-sm);
    font-size: 0.875rem;
    font-weight: 600;
    line-height: 1.25rem;
    text-decoration: none;
    box-shadow: var(--shadow-overlay);
  }

  .skip-link:focus,
  .skip-link:focus-visible {
    width: auto;
    height: auto;
    padding: var(--sp-2) var(--sp-4);
    overflow: visible;
    clip-path: none;
    white-space: normal;
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }

  @media (forced-colors: active) {
    .skip-link:focus,
    .skip-link:focus-visible {
      background: Canvas;
      color: LinkText;
      border: 2px solid Highlight;
      outline: 2px solid Highlight;
      outline-offset: 2px;
    }
  }
</style>
