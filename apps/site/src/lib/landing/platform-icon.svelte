<script lang="ts">
  import tux from "../assets/tux.png";
  import type { EditorDownload } from "./download.ts";

  let { icon }: { icon: EditorDownload["icon"] } = $props();
</script>

{#if icon === "windows"}
  <svg width="14" height="14" viewBox="0 0 21 21" fill="currentColor" aria-hidden="true">
    <path d="M0 0h10v10H0zM11 0h10v10H11zM0 11h10v10H0zM11 11h10v10H11z" />
  </svg>
{:else if icon === "tux"}
  <img src={tux} width="18" height="18" alt="" />
{:else if icon === "apple"}
  <span class="apple" aria-hidden="true"></span>
{:else}
  <span class="download" aria-hidden="true"></span>
{/if}

<style>
  img {object-fit: contain;}

  span {
    width: 18px;
    height: 18px;
    background: currentColor;
  }

  .apple {
    mask: url("../assets/apple.svg") center / contain no-repeat;
  }

  .download {
    mask: url("../assets/tabler/download.svg") center / contain no-repeat;
  }
</style>
