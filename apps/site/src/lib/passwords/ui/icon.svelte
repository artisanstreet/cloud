<script lang="ts">
  const icons = import.meta.glob<string>("../icons/*.svg", { query: "?url", import: "default", eager: true })
  let { name, size = 16 }: { name: string; size?: number } = $props()
  const path = $derived(icons["../icons/" + name + ".svg"])
</script>

<span class="glyph" aria-hidden="true" style:width="{size}px" style:height="{size}px" style:mask-image={'url("' + path + '")'}></span>

<style>
  .glyph {
    display: inline-block;
    flex: none;
    mask-position: center;
    mask-size: contain;
    mask-repeat: no-repeat;
    background-color: currentColor;
  }
</style>
