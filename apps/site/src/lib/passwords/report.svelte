<script lang="ts">
  import { type Entry, type Vault } from "@artisanstreet/passwords"
  import type { Desk } from "./desk.svelte.ts"
  import { Page } from "./navigation.ts"
  import Row from "./ui/row.svelte"
  import Section from "./ui/section.svelte"

  let { desk, vault }: { desk: Desk; vault: Vault } = $props()
  const report = $derived.by(() => {
    const passwords = new Map<string, Entry[]>()
    const short: Entry[] = []
    const factors: Entry[] = []
    for (const item of vault.entries) {
      const content = item.fields.content
      if (item.trashed || content._tag !== "Login" || !content.password) continue
      const group = passwords.get(content.password) ?? []
      group.push(item)
      passwords.set(content.password, group)
      if (content.password.length < 12) short.push(item)
      if (!content.otp && !content.authenticator) factors.push(item)
    }
    const repeated = Array.from(passwords.values()).filter(items => items.length > 1).flat()
    return [
      { name: "Reused passwords", items: repeated, empty: "No repeated passwords in this vault." },
      { name: "Passwords under 12 characters", items: short, empty: "No short passwords in this vault." },
      { name: "Logins without a saved verification code", items: factors, empty: "No logins to review." },
    ]
  })
</script>
{#each report as group (group.name)}
  <Section title={group.name}>
    {#each group.items as entry (entry.id)}
      <Row title={entry.fields.title} detail={entry.fields.content._tag === "Login" ? entry.fields.content.username : ""} onclick={() => desk.go(Page.Item({id:entry.id}))} />
    {:else}
      <Row title={group.empty} icon="circle-check" />
    {/each}
  </Section>
{/each}
<p class="note">These checks run on this device. You may already use another app or a security key for two-step verification.</p>
