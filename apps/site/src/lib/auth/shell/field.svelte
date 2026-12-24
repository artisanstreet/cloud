<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLInputAttributes, MouseEventHandler } from "svelte/elements";
  import { cubicOut } from "svelte/easing";
  import Card from "../card/card.svelte";
  import Continue from "../action/continue.svelte";
  import Hint from "./hint.svelte";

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
    lead = "",
    hint = "",
    invalid = false,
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
    lead?: string;
    hint?: string;
    invalid?: boolean;
  } & Omit<HTMLInputAttributes, "value" | "id"> = $props();

  let focused = $state(false);
  const hinting = $derived(focused && hint !== "");

  const swap = (node: HTMLElement) => {
    const width = node.offsetWidth;
    return {
      duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 250,
      easing: cubicOut,
      css: (t: number, u: number) => `width: ${t * width}px; opacity: ${t}; filter: blur(${u * 2}px)`,
    };
  };
</script>

<label for={id} data-named={named} data-covered={hinting}>{label}</label>
<div class="control">
  <div class="entry" onfocusin={() => (focused = true)} onfocusout={() => (focused = false)}>
    <Card kind="field" {invalid}>
      {#if lead}
        <span class="lead" aria-hidden="true">{lead}</span>
      {/if}
      <input
        {id}
        aria-invalid={invalid}
        aria-describedby={hint ? `${id}-hint` : undefined}
        {...input}
        data-led={lead !== ""}
        readonly={busy || input.readonly}
        bind:value
      />
    </Card>
    {#if hint}
      <Hint id={`${id}-hint`} text={hint} open={hinting} />
    {/if}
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
    transition: opacity 150ms ease-out;
  }

  label[data-covered="true"] {
    opacity: 0;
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

  input[data-led="true"] {
    padding-left: 26px;
  }

  .lead {
    position: absolute;
    top: 0;
    left: 13px;
    line-height: 36px;
    color: var(--kit-muted);
    pointer-events: none;
    user-select: none;
  }

  input::placeholder {
    color: var(--kit-muted);
    opacity: 1;
  }
</style>
