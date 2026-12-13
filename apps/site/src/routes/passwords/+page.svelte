<script lang="ts" effect>
  import { goto } from "$app/navigation"
  import { Effect, Option } from "effect"
  import { VITE_CORE_API_URL } from "$app/env/public"
  import { api } from "@artisanstreet/passwords/api"
  import { active_account } from "../../lib/account/active.ts"
  import App from "../../lib/passwords/app.svelte"

  const account = yield* active_account
  const platform = {
    api: api(import.meta.env.DEV ? location.origin : VITE_CORE_API_URL, fetch.bind(window), Option.getOrUndefined(account)),
    account: true,
    site: location.origin,
    clear_request: () => { void goto(location.pathname + location.search, { shallow: true, replace: true }) },
    label: "Web browser",
    link: (url: string) => Effect.sync(() => { window.open(url, "_blank", "noopener,noreferrer") }),
  }
</script>

<svelte:head>
  <title>Artisan Passwords</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<App {platform} />
