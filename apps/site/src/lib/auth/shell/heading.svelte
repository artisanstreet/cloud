<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    title,
    text,
    alert = false,
    visually_hidden = false,
    focusable = false,
    leading,
  }: { title: string; text?: string | Snippet; alert?: boolean; visually_hidden?: boolean; focusable?: boolean; leading?: Snippet } = $props();
</script>

<div class="heading" class:visually-hidden={visually_hidden}>
  {@render leading?.()}
  <div class="words">
    {#if focusable}
      <h1 tabindex="-1">{title}</h1>
    {:else}
      <h1>{title}</h1>
    {/if}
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

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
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
    overflow-wrap: anywhere;
  }

  p {
    margin: 0;
    font: var(--kit-caption);
    overflow-wrap: anywhere;
    color: var(--kit-muted);
  }
</style>
