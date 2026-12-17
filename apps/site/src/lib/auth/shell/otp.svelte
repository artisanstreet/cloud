<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";

  let {
    id,
    label,
    value = $bindable(""),
    invalid = false,
    ...input
  }: { id: string; label: string; value?: string; invalid?: boolean } & Omit<HTMLInputAttributes, "value" | "id"> = $props();

  const length = 6;
  const cells = Array.from({ length }, (_, index) => index);

  let field: HTMLInputElement | undefined = $state();
  let start = $state(0);
  let end = $state(0);

  const select = () => {
    start = field?.selectionStart ?? 0;
    end = field?.selectionEnd ?? start;
  };
</script>

<svelte:document onselectionchange={select} />

<label for={id}>{label}</label>
<div class="otp">
  <input
    {id}
    aria-invalid={invalid}
    {...input}
    inputmode="numeric"
    autocomplete="one-time-code"
    maxlength={length}
    bind:this={field}
    bind:value={() => value, (next) => (value = next.replace(/\D/g, ""))}
    onselect={select}
    onfocus={select}
  />
  {#each cells as index (index)}
    {#if index === length / 2}
      <span class="dash" aria-hidden="true">–</span>
    {/if}
    <span
      class="cell kit-outline"
      data-invalid={invalid}
      data-current={start === end && index === Math.min(start, length - 1)}
      data-selected={index >= start && index < end}
      aria-hidden="true">{value[index] ?? ""}</span
    >
  {/each}
</div>

<style>
  label {
    display: block;
    margin-bottom: 6px;
    color: var(--kit-ink-dim);
    font: var(--kit-field-name);
  }

  .otp {
    position: relative;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr)) 12px repeat(3, minmax(0, 1fr));
    gap: 4px;
    align-items: center;
    text-align: center;
    font: var(--kit-digit);
    letter-spacing: normal;
  }

  input {
    position: absolute;
    inset: 0;
    z-index: 2;
    width: 100%;
    height: 100%;
    padding: 0;
    opacity: 0;
    cursor: text;
  }

  .cell {
    --outline-radius: var(--kit-radius-well);
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
    height: 44px;
    background: var(--kit-well);
    box-shadow: var(--kit-sunken);
  }

  .dash {
    color: var(--kit-ink-dim);
  }

  .otp:focus-within [data-current="true"] {
    box-shadow: var(--kit-sunken), var(--kit-focus);
  }

  .otp:focus-within [data-selected="true"] {
    background: var(--kit-selection);
  }

  @media (forced-colors: active) {
    .cell {
      border: 1px solid ButtonText;
    }

    .otp:focus-within [data-current="true"] {
      outline: 2px solid Highlight;
    }
  }
</style>
