<script lang="ts">
  import type { Snippet } from "svelte"
  let { caption, heading, actions, children }: { caption: string; heading: Snippet; actions: Snippet; children: Snippet } = $props()
  const id = $props.id()
  let width = $state(0)
  let height = $state(0)
  let lip = $state(0)

  const trace = (inset: number) => {
    const right = width - inset
    const bottom = height - inset
    const top = 38 + inset
    const edge = Math.min(lip - inset, width - 16)
    const cap = 10 - inset
    const shoulder = Math.max(0, Math.min(10 + inset, width - 16 - edge))
    const radius = 16 - inset
    const arc = (r: number, sweep: number, x: number, y: number) => " A " + [r, r, 0, 0, sweep, x, y].join(" ")
    return "M " + inset + " 14" + arc(cap, 1, 10, 4 + inset) + " H " + (edge - cap) +
      arc(cap, 1, edge, 14) + " V " + (top - shoulder) + arc(shoulder, 0, edge + shoulder, top) +
      " H " + (right - radius) + arc(radius, 1, right, top + radius) + " V " + (bottom - radius) +
      arc(radius, 1, right - radius, bottom) + " H 16" + arc(radius, 1, inset, bottom - radius) + " Z"
  }
</script>

<div class="frame" bind:clientWidth={width} bind:clientHeight={height}>
  {#if width && height && lip}
    <svg aria-hidden="true" width={width} height={height}>
      <defs>
        <linearGradient id="{id}-rim" x2="0" y2="1">
          <stop stop-color="var(--rim)" stop-opacity="var(--rim-top)" />
          <stop offset="1" stop-color="var(--rim)" stop-opacity="var(--rim-bottom)" />
        </linearGradient>
        <linearGradient id="{id}-glint" x2="0" y2="1">
          <stop stop-color="var(--white)" stop-opacity="var(--glint-top)" />
          <stop offset="1" stop-color="var(--white)" stop-opacity="var(--glint-bottom)" />
        </linearGradient>
      </defs>
      <path d={trace(.5)} fill="var(--bg)" stroke="url(#{id}-rim)" />
      <path d={trace(1.5)} fill="none" stroke="url(#{id}-glint)" />
    </svg>
  {/if}
  <div class="strip">
    <div class="title" bind:offsetWidth={lip}>{@render heading()}</div>
    <div class="controls">{@render actions()}</div>
  </div>
  <div id="main-content" class="content" tabindex="-1" role="region" aria-label={caption}>
    <div class="page">{@render children()}</div>
  </div>
</div>

<style>
  .frame { position: relative; min-width: 0; min-height: 0; display: grid; grid-template-rows: 38px minmax(0, 1fr); }
  svg { position: absolute; inset: 0; pointer-events: none; }
  .strip { position: relative; display: flex; align-items: end; gap: 12px; justify-content: space-between; }
  .strip .controls { gap: 0; padding-bottom: 4px; flex-wrap: nowrap; }
  .controls :global(button.square) { width: 34px; height: 30px; min-height: 30px; }
  .title { height: 34px; display: flex; gap: 8px; align-items: center; padding: 0 16px 1px 14px; font: 400 14px/21px var(--font-sans); min-width: 0; white-space: nowrap; }
  .content { position: relative; overflow: auto; min-height: 0; border-radius: 0 16px 16px 16px; scrollbar-width: thin; }
  .page { max-width: 952px; padding: 28px 36px 40px; margin-inline: auto; display: flex; flex-direction: column; gap: 30px; }
  @media (max-width: 720px) {
    .page { padding: 18px 12px 28px; gap: 22px; }
    .title { padding-inline: 10px; }
  }
</style>
