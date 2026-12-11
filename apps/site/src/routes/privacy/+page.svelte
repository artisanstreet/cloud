<script lang="ts">
  import Document from "../../lib/legal/document.svelte";
  import source from "../../lib/legal/privacy.md?raw";
</script>

<svelte:head>
  <title>Privacy Policy | Artisan Street</title>
  <meta name="description" content="What personal data Artisan Street collects, why, and your rights." />
</svelte:head>

<Document {source} current="privacy" />
