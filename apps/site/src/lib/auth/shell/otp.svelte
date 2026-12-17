<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";
  import Hint from "./hint.svelte";

  let {
    id,
    label,
    value = $bindable(""),
    hint = "",
    invalid = false,
    ...input
  }: { id: string; label: string; value?: string; hint?: string; invalid?: boolean } & Omit<HTMLInputAttributes, "value" | "id"> = $props();

  const length = 6;
  const cells = Array.from({ length }, (_, index) => index);

  let field: HTMLInputElement | undefined = $state();
  let focused = $state(false);
  const hinting = $derived(focused && hint !== "");
  let start = $state(0);
  let end = $state(0);

  const select = () => {
    start = field?.selectionStart ?? 0;
    end = field?.selectionEnd ?? start;
  };
</script>

<svelte:document onselectionchange={select} />

<label for={id} data-covered={hinting}>{label}</label>
<div class="otp" onfocusin={() => (focused = true)} onfocusout={() => (focused = false)}>
  <input
    {id}
    aria-invalid={invalid}
    aria-describedby={`${id}-hint`}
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
  <div class="hint"><Hint id={`${id}-hint`} text={hint} open={hinting} /></div>
</div>

<style>
  label {
    display: block;
    margin-bottom: 6px;
    color: var(--kit-ink-dim);
    font: var(--kit-field-name);
    transition: opacity 150ms ease-out;
  }

  label[data-covered="true"] {
    opacity: 0;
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

  .hint {
    position: absolute;
    inset: 0;
    font: var(--kit-caption);
    letter-spacing: -0.04em;
    text-align: left;
    pointer-events: none;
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
