<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";
  import Cells from "./cells.svelte";

  let {
    id,
    label,
    value = $bindable(""),
    invalid = false,
    length = 6,
    digits = true,
    ...input
  }: {
    id: string;
    label: string;
    value?: string;
    invalid?: boolean;
    length?: number;
    digits?: boolean;
  } & Omit<HTMLInputAttributes, "value" | "id"> = $props();

  const unwanted = $derived(digits ? /\D/g : /[^A-Za-z0-9_-]/g);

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
<Cells {value} {length} {invalid} start={Math.min(start, value.length)} end={Math.min(end, value.length)}>
  <input
    {id}
    aria-invalid={invalid}
    inputmode={digits ? "numeric" : "text"}
    autocomplete={digits ? "one-time-code" : "off"}
    autocapitalize="none"
    spellcheck={false}
    {...input}
    bind:this={field}
    bind:value={() => value, (next) => (value = next.replace(unwanted, "").slice(0, length))}
    onselect={select}
    onfocus={select}
  />
</Cells>

<style>
  label {
    display: block;
    margin-bottom: 6px;
    color: var(--kit-ink-dim);
    font: var(--kit-field-name);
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
</style>
