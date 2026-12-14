<script lang="ts" effect>
  import { Effect } from "effect"
  import { passphrase } from "@artisanstreet/passwords"
  import type { Desk } from "./desk.svelte.ts"
  import Field from "./ui/field.svelte"
  import Button from "./ui/button.svelte"

  let { desk, label, password = $bindable(), confirm = $bindable() }: {
    desk: Desk
    label: string
    password: string
    confirm: string
  } = $props()
  let visible = $state(false)
  const suggest = Effect.gen(function* () {
    password = yield* passphrase()
    confirm = ""
    visible = true
  })
</script>

<p class="note">Use at least 15 characters or generate eight random words on this device.</p>
<Field {label}>
  {#if visible}
    <textarea autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" rows="2" maxlength="2048" bind:value={() => password, value => password = value.replace(/[\r\n]/g, "")}></textarea>
  {:else}
    <input type="password" autocomplete="new-password" bind:value={password} maxlength="2048" />
  {/if}
</Field>
<div class="controls">
  <Button icon="eye" aria-pressed={visible} disabled={desk.busy} onclick={() => visible = !visible}>{visible ? "Hide" : "Show"}</Button>
  <Button icon="refresh" disabled={desk.busy} onclick={yield* desk.handle(suggest)}>Generate</Button>
  {#if visible && password}
    <Button icon="copy" tone="quiet" aria-label="Copy passphrase" disabled={desk.busy} onclick={yield* desk.copy(password)} />
  {/if}
</div>
<Field label="Confirm passphrase"><input type="password" autocomplete="new-password" bind:value={confirm} maxlength="2048" /></Field>
