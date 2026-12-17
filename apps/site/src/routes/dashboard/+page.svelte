<script lang="ts" effect>
  import "@artisanstreet/ui/default-button.css";
  import "@artisanstreet/ui/danger-button.css";
  import { Effect } from "effect";
  import Card from "../../lib/card/card.svelte";
  import {
    format_bytes,
    load_overview,
    OverviewState,
    quota_percent,
    revoke_enrolled_machine,
  } from "../../lib/dashboard/overview.ts";

  let revision = $state(0);
  let state: OverviewState = $state(OverviewState.Loading());
  const load_for = (_rev: number) => load_overview;
  state = yield* load_for(revision);

  const revoke = (machine_id: string) =>
    Effect.gen(function* () {
      yield* revoke_enrolled_machine(machine_id);
      revision += 1;
    });

  const retry = Effect.sync(() => {
    revision += 1;
  });
</script>

<main id="main-content" tabindex="-1">
  <header class="head">
    <h1>Overview</h1>
    <p>Artisan Datagram Relay quota and machines enrolled in your account.</p>
  </header>

  {#if OverviewState.$is("Loading")(state)}
    <p class="muted" role="status" aria-live="polite">Loading account infrastructure…</p>
  {:else if OverviewState.$is("Failed")(state)}
    <Card>
      <div class="section" role="alert">
        <p>{state.message}</p>
        <button class="default-button" onclick={yield* retry}>Try again</button>
      </div>
    </Card>
  {:else if OverviewState.$is("Ready")(state)}
    {@const pct = quota_percent(state.quota.bytes_used, state.quota.bytes_limit)}
    {@const used_text = format_bytes(state.quota.bytes_used)}
    {@const limit_text = format_bytes(state.quota.bytes_limit)}
    <section class="grid">
      <Card>
        <div class="section">
          <div class="row-head">
            <div>
              <h2 id="relay-quota-heading">Artisan Datagram Relay</h2>
              <p class="muted">
                Stateless end-to-end encrypted relay and pairing broker. Period {state.quota.period}, resets
                {new Date(state.quota.resets_at).toLocaleDateString()}.
              </p>
            </div>
            <span class="pill">{state.quota.plan.toUpperCase()}</span>
          </div>

          <div class="meter-row">
            <span>{used_text} / {limit_text}</span>
            <span class="muted">{pct}%</span>
          </div>
          <div
            class="track"
            role="progressbar"
            aria-labelledby="relay-quota-heading"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuetext={`${used_text} of ${limit_text} (${pct}%)`}
          >
            <div class="fill" style:width={`${pct}%`}></div>
          </div>
        </div>
      </Card>

      <Card>
        <div class="section">
          <div class="row-head">
            <div>
              <h2>Machines</h2>
              <p class="muted">Enrolled Forges reachable through your account.</p>
            </div>
            <span class="muted">{state.machines.filter((m) => !m.revoked_at).length} active</span>
          </div>

          {#if state.machines.length === 0}
            <p class="muted">No machines enrolled yet. Run <code>ae pair</code> or sign in from Artisan Editor.</p>
          {:else}
            <ul class="machine-list">
              {#each state.machines as machine (machine.id)}
                <li class="machine-row">
                  <div class="machine-meta">
                    <strong>{machine.label || machine.id}</strong>
                    <span class="muted mono">{machine.id}</span>
                  </div>
                  <div class="machine-actions">
                    {#if machine.revoked_at}
                      <span class="pill revoked">Revoked</span>
                    {:else}
                      <span class="pill active">Active</span>
                      <button
                        class="danger-button"
                        aria-label={`Revoke ${machine.label?.trim() || machine.id}`}
                        onclick={yield* revoke(machine.id)}
                      >
                        Revoke
                      </button>
                    {/if}
                  </div>
                </li>
              {/each}
            </ul>
          {/if}
        </div>
      </Card>
    </section>
  {/if}
</main>

<style>
  main {
    min-height: 100dvh;
    max-width: 880px;
    padding: 40px 32px;
    display: flex;
    flex-direction: column;
    gap: 24px;
  }

  .head h1 {
    margin: 0 0 6px;
    font-size: 24px;
    font-weight: 500;
  }

  .head p,
  .muted {
    margin: 0;
    color: var(--ink-dim);
    font-size: 14px;
  }

  .grid {
    display: flex;
    flex-direction: column;
    gap: 20px;
    min-width: 0;
  }

  .section {
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }

  .section code {
    overflow-wrap: anywhere;
  }

  .row-head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px 16px;
  }

  .row-head > div {
    min-width: 0;
    flex: 1 1 12rem;
  }

  .row-head h2 {
    margin: 0 0 4px;
    font-size: 16px;
    font-weight: 500;
  }

  .meter-row {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 4px 12px;
    font-size: 13px;
  }

  .track {
    height: 10px;
    border-radius: 999px;
    background: var(--surface-2);
    border: 1px solid var(--control-edge);
    overflow: hidden;
  }

  .fill {
    height: 100%;
    border-radius: 999px;
    background: var(--accent);
    transition: width 180ms ease;
  }

  .pill {
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.06em;
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--surface);
    border: 1px solid var(--panel-edge);
    color: var(--ink);
  }

  .pill.active {
    color: var(--ok);
  }

  .pill.revoked {
    color: var(--ink-dim);
  }

  .machine-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .machine-row {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 12px 16px;
    padding-top: 10px;
    border-top: 1px solid var(--line);
  }

  .machine-meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1 1 10rem;
  }

  .machine-meta strong {
    overflow-wrap: anywhere;
  }

  .machine-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .mono {
    font-family: var(--font-mono, monospace);
    font-size: 12px;
    overflow-wrap: anywhere;
    word-break: break-word;
  }

  @media (max-width: 720px) {
    main {
      min-height: 0;
      padding: 20px 16px;
    }

    .section {
      padding: 16px;
    }
  }
</style>
