<script lang="ts" effect>
  import type { Desk } from "../desk.svelte.ts"
  import Row from "./row.svelte"
  import Button from "./button.svelte"
  let { desk, label, value, secret = false, mono = false }: {
    desk: Desk; label: string; value: string; secret?: boolean; mono?: boolean
  } = $props()
  let visible = $state(false)
</script>

{#if value}
  <Row title={label}>
    {#if secret && !visible}
      <span class="note" aria-label="Hidden">••••••••••</span>
    {:else if mono || secret}
      <code>{value}</code>
    {:else}
      <span class="note" style:white-space="pre-wrap">{value}</span>
    {/if}
    {#snippet action()}
      {#if secret}
        <Button icon="eye" tone="quiet" aria-label={(visible ? "Hide " : "Show ") + label.toLowerCase()} title={visible ? "Hide" : "Show"} aria-pressed={visible} onclick={() => visible = !visible} />
      {/if}
      <Button icon="copy" tone="quiet" aria-label={"Copy " + label.toLowerCase()} title={"Copy " + label.toLowerCase()} onclick={yield* desk.copy(value)} />
    {/snippet}
  </Row>
{/if}
