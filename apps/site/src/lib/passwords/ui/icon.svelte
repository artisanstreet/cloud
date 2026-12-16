<script lang="ts">
  const icons = Object.fromEntries(
    Object.entries(
      import.meta.glob<string>("../icons/*.svg", { query: "?raw", import: "default", eager: true }),
    ).map(([path, raw]) => [
      path,
      raw.replace("<svg ", '<svg aria-hidden="true" focusable="false" '),
    ]),
  )
  let { name, size = 16 }: { name: string; size?: number } = $props()
  const markup = $derived(icons["../icons/" + name + ".svg"])
</script>

<span class="glyph" aria-hidden="true" style:width="{size}px" style:height="{size}px">
  {#if markup}{@html markup}{/if}
</span>

<style>
  .glyph {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
  }
  .glyph :global(svg) {
    width: 100%;
    height: 100%;
    display: block;
  }
</style>
