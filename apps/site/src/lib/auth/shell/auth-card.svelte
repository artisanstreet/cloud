<script lang="ts">
  import type { Snippet } from "svelte";
  import Card from "../card/card.svelte";

  let { children, padded = true }: { children: Snippet; padded?: boolean } = $props();
</script>

<main>
  <div class="frame">
    <Card radius="var(--outer-radius)">
      <div class="stack">
        <header>
          <span class="wordmark" role="img" aria-label="Artisan"></span>
        </header>
        <div class="inner">
          <Card surface="color-mix(in oklch, var(--bg-raised), var(--ink) 6%)" radius="var(--inner-radius)">
            {#if padded}
              <div class="body">{@render children()}</div>
            {:else}
              {@render children()}
            {/if}
          </Card>
        </div>
      </div>
    </Card>
  </div>
</main>

<style>
  main {
    min-height: 100dvh;
    display: grid;
    place-items: center;
  }

  .frame {
    position: relative;
    z-index: 1;
    --inset: var(--sp-2);
    --outer-radius: calc(var(--radius-md) + var(--inset));
    --field-inset: var(--sp-4);
    --field-radius: var(--radius-sm);
    --field-height: 2.25rem;
    display: flex;
    flex-direction: column;
    width: min(25rem, 100% - 2rem);
    min-height: 16rem;
  }

  .stack {
    flex: 1;
    display: flex;
    flex-direction: column;
  }

  header {
    padding: var(--sp-6);
  }

  .wordmark {
    display: block;
    height: 4.5rem;
    aspect-ratio: 311 / 512;
    background-color: currentColor;
    mask-image: url("../assets/wordmark.svg");
    mask-position: center;
    mask-size: contain;
    mask-repeat: no-repeat;
  }

  .inner {
    flex: 1;
    display: flex;
    flex-direction: column;
    --inner-radius: var(--radius-md);
    margin: 0 var(--inset) var(--inset);
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: var(--sp-4);
    padding: var(--field-inset);
  }
</style>
