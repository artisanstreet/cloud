<script lang="ts">
  import Downloads from "../../../lib/landing/downloads.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<Downloads {data} />
