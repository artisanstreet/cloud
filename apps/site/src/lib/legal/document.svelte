<script lang="ts">
  import { marked } from "marked";

  type Page = "terms" | "privacy";

  let { source, current }: { source: string; current: Page } = $props();

  const html = $derived(marked.parse(source, { async: false }));
</script>

<div class="page">
  <header>
    <a class="home" href="/">Artisan Street</a>
    <nav aria-label="Legal">
      <a class="tab" href="/terms" aria-current={current === "terms" ? "page" : undefined}>Terms</a>
      <a class="tab" href="/privacy" aria-current={current === "privacy" ? "page" : undefined}>Privacy</a>
    </nav>
  </header>
  <main class="document">
    {@html html}
  </main>
</div>

<style>
  .page {
    max-width: 46rem;
    margin: 0 auto;
    padding: 2rem 1.5rem 6rem;
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 3rem;
  }

  .home {
    color: var(--ink);
    font-weight: 600;
    text-decoration: none;
  }

  nav {
    display: flex;
    gap: 1.25rem;
  }

  .tab {
    color: var(--ink-dim);
    text-decoration: none;
  }

  .tab[aria-current="page"] {
    color: var(--ink);
  }

  .document :global(h1) {
    margin: 0 0 0.5rem;
    font-family: var(--font-display);
    font-size: 2.25rem;
    line-height: 1.15;
  }

  .document :global(h1 + p) {
    margin-top: 0;
    color: var(--ink-dim);
  }

  .document :global(h2) {
    margin: 2.5rem 0 0.75rem;
    font-size: 1.25rem;
    line-height: 1.3;
  }

  .document :global(p),
  .document :global(ul),
  .document :global(ol) {
    margin: 0 0 1rem;
  }

  .document :global(li) {
    margin-bottom: 0.4rem;
  }

  .document :global(code) {
    font-family: var(--font-mono);
    font-size: 0.9em;
  }

  .document :global(table) {
    width: 100%;
    margin: 0 0 1.5rem;
    border-collapse: collapse;
    font-size: 0.95rem;
  }

  .document :global(th),
  .document :global(td) {
    padding: 0.6rem 0.75rem 0.6rem 0;
    border-bottom: 1px solid var(--line);
    text-align: left;
    vertical-align: top;
  }

  .document :global(th) {
    color: var(--ink-dim);
    font-weight: 500;
  }

  @media (max-width: 40rem) {
    .document :global(table) {
      display: block;
      overflow-x: auto;
    }
  }
</style>
