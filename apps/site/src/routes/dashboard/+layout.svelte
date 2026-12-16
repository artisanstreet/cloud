<script lang="ts" effect>
  import { Effect } from "effect";
  import { Session } from "../../lib/account/account.ts";
  import { load_session } from "../../lib/account/session.ts";
  import { profile_state } from "../../lib/account/profile-state.svelte.ts";
  import type { Snippet } from "svelte";
  import Sidebar from "../../lib/sidebar/sidebar.svelte";
  import { sidebar_state } from "../../lib/sidebar/state.svelte.ts";
  import SettingsDialog from "../../lib/settings/dialog.svelte";
  import { theme_name, theme_state } from "../../lib/theme/state.svelte.ts";

  let { children }: { children: Snippet } = $props();

  let session: Session = $state(Session.Loading());
  const load_current_session = (_revision: number) => load_session;
  session = yield* load_current_session(profile_state.revision);
  const retry = Effect.sync(() => window.location.reload());

  $effect(() => {
    const name = theme_name(theme_state.current);
    document.documentElement.dataset.theme = name;
    document.documentElement.style.colorScheme = name;
  });
</script>

<svelte:head>
  <title>Dashboard | Artisan Street</title>
  <meta name="description" content="Your Artisan Street account." />
</svelte:head>

{#if Session.$is("SignedIn")(session)}
<div class="shell">
  <header class="mobile-bar">
    <button
      type="button"
      class="menu-button"
      aria-label="Open navigation menu"
      aria-controls="sidebar-drawer"
      aria-expanded={sidebar_state.mobile_open}
      onclick={sidebar_state.open_mobile}
    >
      <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">
        <path d="M3 5h14M3 10h14M3 15h14" />
      </svg>
      <span>Menu</span>
    </button>
    <span class="mobile-brand">Artisan Street</span>
  </header>
  <Sidebar {session} />
  <div class="content">
    {@render children()}
  </div>
</div>
<SettingsDialog />
{:else if Session.$is("Unreachable")(session)}
  <div class="session-status" role="alert">
    <p>We couldn’t reach your account. Please try again.</p>
    <button onclick={yield* retry}>Try again</button>
  </div>
{/if}

<style>
  .session-status {
    display: grid;
    justify-items: center;
    align-content: center;
    min-height: 100dvh;
    gap: 16px;
  }

  .shell {
    display: flex;
    min-height: 100dvh;
  }

  .mobile-bar {
    display: none;
  }

  .menu-button {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-2);
    padding: var(--sp-2) var(--sp-3);
    min-height: 2.25rem;
    font: inherit;
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--ink);
    background: var(--bg-raised);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    cursor: pointer;
  }

  .menu-button:hover {
    background: var(--hover);
  }

  .mobile-brand {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--ink);
    letter-spacing: -0.02em;
  }

  .content {
    position: relative;
    flex: 1;
    min-width: 0;
  }

  @media (max-width: 720px) {
    .shell {
      flex-direction: column;
    }

    .mobile-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--sp-3);
      padding: var(--sp-3) var(--sp-4);
      background: var(--bg);
      border-bottom: 1px solid var(--line);
    }
  }
</style>
