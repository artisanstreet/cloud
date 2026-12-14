<script lang="ts">
  import type { Snippet } from "svelte"
  import Outline from "../../landing/outline.svelte"
  let {title, children}: {title:string;children:Snippet} = $props()
</script>
<main>
  <Outline responsive radius={20} />
  <h1>{title}</h1>
  {@render children()}
</main>

<style>
  main { display: flex; flex-direction: column; gap: 16px; width: min(560px, 100% - 24px); padding: 20px; border-radius: 20px; background: var(--bg); box-shadow: var(--overlay); position: relative; overflow-wrap: anywhere; }
</style>
