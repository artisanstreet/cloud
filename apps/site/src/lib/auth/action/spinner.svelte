<svelte:options namespace="svg" />

<g>
  <circle cx="15" cy="15" r="8.5" stroke-opacity="0.18" />
  <path d="M15 6.5a8.5 8.5 0 0 1 8.5 8.5" />
</g>

<style>
  g {
    transform-origin: 15px 15px;
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    g {
      animation: none;
    }
  }
</style>
