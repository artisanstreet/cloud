<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    title,
    text,
    alert = false,
    leading,
  }: { title: string; text?: string | Snippet; alert?: boolean; leading?: Snippet } = $props();
</script>

<div class="heading">
  {@render leading?.()}
  <div class="words">
    <h1>{title}</h1>
    {#if text}
      <p role={alert ? "alert" : undefined}>
        {#if typeof text === "string"}
          {text}
        {:else}
          {@render text()}
        {/if}
      </p>
    {/if}
  </div>
</div>

<style>
  .heading {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .words {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  h1 {
    margin: 0;
    font: var(--kit-title);
  }

  p {
    margin: 0;
    font: var(--kit-caption);
    color: var(--kit-muted);
  }
</style>
