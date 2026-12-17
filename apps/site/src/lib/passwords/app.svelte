<script lang="ts" effect>
  import { onMount, untrack } from "svelte"
  import type { Platform } from "./platform.ts"
  import { Desk } from "./desk.svelte.ts"
  import Authorize from "./authorize.svelte"
  import Gate from "./gate.svelte"
  import Autofill from "./autofill.svelte"
  import Passkey from "./passkey.svelte"
  import Workspace from "./workspace.svelte"
  import Announcer from "./ui/announcer.svelte"
  import "../landing/editor.css"
  import "./editor.css"

  let { platform }: { platform: Platform } = $props()
  const desk = new Desk(untrack(() => platform))
  yield* desk.start
  onMount(() => {
    const dispose = desk.observe()
    const timer = setInterval(desk.tick, 1000)
    return () => {
      clearInterval(timer)
      dispose?.()
      desk.close()
    }
  })
</script>

<svelte:head>
  <meta name="color-scheme" content={desk.dark ? "dark" : "only light"} />
</svelte:head>

<svelte:window onpointerdown={desk.touch} onkeydown={desk.touch} onfocus={desk.tick} onhashchange={desk.open_request} onpagehide={desk.close} />
<svelte:document onvisibilitychange={desk.tick} />

<div class="landing passwords" class:dark={desk.dark}>
  <Announcer {desk} />
  {#if desk.authorization}
    <Authorize {desk} request={desk.authorization} />
  {:else if desk.current && desk.application && platform.device}
    <Autofill {desk} session={desk.current} application={desk.application} device={platform.device} />
  {:else if desk.current && desk.ceremony && platform.passkeys}
    <Passkey {desk} transaction={desk.ceremony} service={platform.passkeys} />
  {:else if desk.current}
    <Workspace {desk} session={desk.current} />
  {:else}
    <Gate {desk} />
  {/if}
</div>
