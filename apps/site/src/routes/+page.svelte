<script lang="ts">
  import Landing from "../lib/landing/page.svelte";
  import Products from "../lib/landing/products.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<Landing {data}>
  <Products />
</Landing>
