<script lang="ts">
  import "@artisanstreet/ui/editor-kit.css";
  import type { Snippet } from "svelte";
  import { page } from "$app/state";
  import Card from "../card/card.svelte";

  let { children, padded = true }: { children: Snippet; padded?: boolean } = $props();
</script>

<main data-kit={page.data["theme"] ?? "system"}>
  <div class="frame">
    <Card kind="card">
      <header>
        <span class="wordmark" role="img" aria-label="Artisan"></span>
      </header>
      <Card kind="inset">
        {#if padded}
          <div class="body">{@render children()}</div>
        {:else}
          {@render children()}
        {/if}
      </Card>
    </Card>
  </div>
</main>

<style>
  main {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    place-items: center;
    min-height: 100dvh;
    padding: 32px 16px;
    background: linear-gradient(
      in oklab,
      light-dark(color-mix(in oklab, var(--kit-frame), black 1.65%), color-mix(in oklab, var(--kit-frame), white 2.2%)),
      var(--kit-frame) 20.9%
    );
  }

  .frame {
    width: min(400px, 100%);
  }

  header {
    display: flex;
    padding: 16px;
    margin-bottom: 8px;
  }

  .wordmark {
    display: block;
    height: 72px;
    aspect-ratio: 136.675 / 225.15;
    background-color: currentColor;
    mask: url("../assets/wordmark.svg") center / contain no-repeat;
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 12px;
  }
</style>
