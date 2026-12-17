<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLInputAttributes, MouseEventHandler } from "svelte/elements";
  import { cubicOut } from "svelte/easing";
  import Card from "../card/card.svelte";
  import Continue from "../action/continue.svelte";

  let {
    id,
    label,
    value = $bindable(""),
    busy = false,
    named = false,
    action = true,
    cancel,
    onstop,
    back_label,
    ...input
  }: {
    id: string;
    label: string;
    value?: string;
    busy?: boolean;
    named?: boolean;
    action?: boolean;
    cancel?: Snippet | undefined;
    onstop?: MouseEventHandler<HTMLButtonElement> | undefined;
    back_label?: string;
  } & Omit<HTMLInputAttributes, "value" | "id"> = $props();

  const swap = (node: HTMLElement) => {
    const width = node.offsetWidth;
    return {
      duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 250,
      easing: cubicOut,
      css: (t: number, u: number) => `width: ${t * width}px; opacity: ${t}; filter: blur(${u * 2}px)`,
    };
  };
</script>

<label for={id} data-named={named}>{label}</label>
<div class="control">
  <div class="entry">
    <Card kind="field">
      <input {id} {...input} readonly={busy || input.readonly} bind:value />
    </Card>
  </div>
  {#if action}
    <div class="action" transition:swap>
      <Continue {busy} empty={value.trim() === ""} {back_label} {onstop} />
    </div>
  {/if}
  {#if cancel}
    <div class="cancel" transition:swap>
      {@render cancel()}
    </div>
  {/if}
</div>

<style>
  label {
    display: block;
    margin-bottom: 6px;
    color: var(--kit-ink-dim);
    font: var(--kit-field-name);
  }

  label[data-named="false"] {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .control {
    display: flex;
  }

  .entry {
    position: relative;
    z-index: 1;
    flex: 1;
    min-width: 0;
  }

  .action,
  .cancel {
    flex: none;
  }

  .cancel {
    display: flex;
    justify-content: flex-end;
    width: 44px;
  }

  input {
    width: 100%;
    height: 36px;
    padding: 0 13px;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
    background: transparent;
    border: 0;
    border-radius: inherit;
    outline: none;
  }

  input::placeholder {
    color: var(--kit-muted);
    opacity: 1;
  }
</style>
