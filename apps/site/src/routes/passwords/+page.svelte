<script lang="ts" effect>
  import { goto } from "$app/navigation"
  import { Effect, Option } from "effect"
  import { VITE_CORE_API_URL } from "$app/env/public"
  import type { Operation } from "@artisanstreet/passwords"
  import { chrome_desktop, prepare_offline } from "../../lib/passwords/offline.ts"
  import { api } from "@artisanstreet/passwords/api"
  import { active_account } from "../../lib/account/active.ts"
  import {version} from "../../../../../packages/env/package.json"
  import App from "../../lib/passwords/app.svelte"

  const archive = Object.values(import.meta.glob<string>("../../../../passwords/dist/artisan-passwords-chrome.zip", { eager:true,query:"?url",import:"default" }))[0]
  let installer = $state.raw<Operation<void> | null>(null)
  yield* prepare_offline((action) => installer = action)
  const account = yield* active_account
  const top_level=window.self===window.top
  const platform = {
    api: api(import.meta.env.DEV ? location.origin : VITE_CORE_API_URL, fetch.bind(window), Option.getOrUndefined(account)),
    account: true,
    toolkit: location.origin + "/downloads/artisanstreet-env-"+version+".tgz",
    ...(archive && chrome_desktop() ? {archive} : {}),
    get installer() { return installer },
    site: location.origin,
    clear_authorization: () => { void goto(location.pathname, { shallow: true, replace: true }) },
    clear_request: () => { void goto(location.pathname + location.search, { shallow: true, replace: true }) },
    label: "Web browser",
    link: (url: string) => Effect.sync(() => { window.open(url, "_blank", "noopener,noreferrer") }),
  }
</script>

<svelte:head>
  <title>Artisan Passwords</title>
  <link rel="manifest" href="/passwords.webmanifest" />
  <link rel="icon" href="/passwords.svg" />
  <meta name="robots" content="noindex" />
</svelte:head>

{#if top_level}<App {platform} />{/if}
