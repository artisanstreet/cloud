<script lang="ts">
  import Document from "../../lib/legal/document.svelte";
  import source from "../../lib/legal/terms.md?raw";
</script>

<svelte:head>
  <title>Terms of Service | Artisan Street</title>
  <meta name="description" content="The terms for using Artisan Street accounts and services." />
</svelte:head>

<Document {source} current="terms" />
