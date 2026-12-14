<script lang="ts" effect>
  import type { Desk } from "./desk.svelte.ts"
  import Section from "./ui/section.svelte"
  import Row from "./ui/row.svelte"
  import Button from "./ui/button.svelte"

  let {desk, welcome=false}:{desk:Desk; welcome?:boolean} = $props()
  const installer=$derived(desk.platform.installer)
  const archive=$derived(desk.platform.archive)
</script>

{#if installer || archive}
  <Section title={welcome ? "" : "Install Passwords"}>
    {#if installer}
      <Row title="Artisan Passwords" icon="device-laptop" detail="Open your vault in its own window, even offline.">
        {#snippet action()}<Button disabled={desk.busy} onclick={yield* desk.handle(installer)}>Install</Button>{/snippet}
      </Row>
    {/if}
    {#if archive}
      <Row title="Artisan Passwords for Chrome" icon="world" detail="Extract the ZIP. In chrome://extensions turn on Developer mode, choose Load unpacked and select the extracted folder.">
        {#snippet action()}<a href={archive} download="artisan-passwords-chrome.zip">Download ZIP</a>{/snippet}
      </Row>
    {/if}
  </Section>
{/if}
