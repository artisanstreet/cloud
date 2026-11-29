<script lang="ts">
  interface Props {
    readonly glyph?: string;
    readonly pitch?: number;
  }

  let { glyph = "Aa", pitch = 9 }: Props = $props();
</script>

<div class="pixel-field" style:--pitch="{pitch}px" aria-hidden="true">
  <span class="pixel-glyph">{glyph}</span>
</div>

<style>
  .pixel-field {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
  }

  .pixel-field::before {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg,
      rgba(141, 178, 216, 1) 0 22%, transparent 22% 33.3%,
      rgba(220, 236, 255, 1) 33.3% 55%, transparent 55% 66.6%,
      rgba(169, 200, 230, 1) 66.6% 88%, transparent 88%) 0 0 / var(--pitch) var(--pitch);
    mask: linear-gradient(180deg, transparent 0 14%, #000 14% 100%) 0 0 / var(--pitch) var(--pitch);
    opacity: var(--field-rest, 0.06);
  }

  .pixel-glyph {
    position: absolute;
    inset: var(--glyph-inset, auto -0.04em -0.2em auto);
    font-family: var(--font-display);
    font-weight: 600;
    font-size: var(--glyph-size, 34rem);
    line-height: 1;
    letter-spacing: -0.04em;
    color: transparent;
    background: linear-gradient(90deg,
      rgba(141, 178, 216, 1) 0 22%, transparent 22% 33.3%,
      rgba(236, 244, 255, 1) 33.3% 55%, transparent 55% 66.6%,
      rgba(169, 200, 230, 1) 66.6% 88%, transparent 88%) 0 0 / var(--pitch) var(--pitch);
    -webkit-background-clip: text;
    background-clip: text;
    opacity: var(--glyph-opacity, 0.5);
    animation: glyph-scan 6s ease-in-out infinite;
  }

  @keyframes glyph-scan {
    0%, 100% { opacity: var(--glyph-opacity, 0.5); }
    50% { opacity: calc(var(--glyph-opacity, 0.5) * 0.7); }
  }

  @media (prefers-reduced-motion: reduce) {
    .pixel-glyph { animation: none; }
  }
</style>
