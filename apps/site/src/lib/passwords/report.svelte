<script lang="ts">
  import { report, type Finding } from "@artisanstreet/passwords/report"
  import type { Desk } from "./desk.svelte.ts"
  import { Page } from "./navigation.ts"
  import Row from "./ui/row.svelte"
  import Section from "./ui/section.svelte"

  let { desk }: { desk: Desk } = $props()
  const checks = $derived(report(desk.vaults.map(({packet, vault}) => ({id:packet.access.vault, vault}))))
  const groups = $derived([
    { name: "Reused passwords", items: checks.repeated, empty: "No repeated passwords across your vaults." },
    { name: "Passwords under 15 characters", items: checks.short, empty: "No short passwords across your vaults." },
    { name: "Logins without a saved code or matching passkey", items: checks.factors, empty: "No logins to review." },
  ])
  const open = (item: Finding) => {
    desk.selected.id = item.vault
    desk.go(Page.Item({ id:item.id, via:"Security" }))
  }
</script>
{#each groups as group (group.name)}
  <Section title={group.name}>
    {#each group.items as item (item.vault + "/" + item.id)}
      <Row title={item.title} detail={item.detail} onclick={() => open(item)} />
    {:else}
      <Row title={group.empty} icon="circle-check" />
    {/each}
  </Section>
{/each}
<p class="note">Checks run on this device across trusted vaults. A passkey matches the same website and username. You may already use another app or a security key.</p>
<p class="note">Change reused or short passwords on the website first, then update the saved login.</p>
