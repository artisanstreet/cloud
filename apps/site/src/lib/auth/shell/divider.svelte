<script lang="ts">
  let { label }: { label: string } = $props();
</script>

<div role="separator"><span>{label}</span></div>

<style>
  div {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 4px 0;
    color: var(--kit-muted);
    font: var(--kit-caption);
  }

  div::before,
  div::after {
    content: "";
    flex: 1;
    height: 2px;
    background: linear-gradient(var(--kit-line-shade) 1px, var(--kit-line-light) 1px);
  }
</style>
