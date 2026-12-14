<script lang="ts">
  import type { Permission } from "@artisanstreet/passwords"
  import Field from "./ui/field.svelte"
  let { credentials = $bindable(), factors = $bindable(), ceiling }: {
    credentials: Permission
    factors: Permission
    ceiling?: { credentials: Permission; factors: Permission }
  } = $props()
  const levels = ["Never", "Ask", "Always"] as const
  const choices = (max: Permission = "Always") => levels.slice(0, levels.indexOf(max) + 1)
</script>

<div class="controls">
  <Field label="Credentials">
    <select bind:value={credentials}>
      {#each choices(ceiling?.credentials) as choice (choice)}<option value={choice}>{choice}</option>{/each}
    </select>
  </Field>
  <Field label="Verification codes">
    <select bind:value={factors}>
      {#each choices(ceiling?.factors) as choice (choice)}<option value={choice}>{choice}</option>{/each}
    </select>
  </Field>
</div>
{#if credentials === "Always" && factors === "Always"}
  <p class="note">An authorized agent can use both factors without further approval.</p>
{/if}
