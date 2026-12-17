<script lang="ts">
  import artisan_neo from "@artisanstreet/ui/fonts/artisan-neo/variable.woff2";
  import type { Snippet } from "svelte";
  import DebugPanel from "../../lib/auth/debug/panel.svelte";

  let { children }: { children: Snippet } = $props();
</script>

<svelte:head>
  <link rel="preload" href={artisan_neo} as="font" type="font/woff2" crossorigin="anonymous" />
  <title>Sign In | Artisan Street</title>
  <meta name="description" content="Sign in to Artisan Street or create an account." />
</svelte:head>

{#if import.meta.env.DEV}
  <DebugPanel />
{/if}

{@render children()}
