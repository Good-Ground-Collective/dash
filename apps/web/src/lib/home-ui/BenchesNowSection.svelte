<script lang="ts">
  import type { AgentSession } from '#lib/agents/agent-session-contracts.ts';
  import type { BenchFeed } from '#lib/benches/live-benches.ts';
  import { BenchesNow } from '#lib/home/benches-now.ts';
  import BenchPresencePill from '#lib/benches-ui/BenchPresencePill.svelte';
  import HomeSection from '#lib/home-ui/HomeSection.svelte';

  let {
    feed,
    sessions,
    sessionsLoaded,
    noActiveWorkspace,
    benchesWithoutWorkspace,
    now,
  }: {
    feed: BenchFeed;
    sessions: readonly AgentSession[];
    sessionsLoaded: boolean;
    /** Whether the sessions are missing because the person is acting in no workspace. */
    noActiveWorkspace: boolean;
    /** Whether the benches were refused for the same reason. */
    benchesWithoutWorkspace: boolean;
    now: Date;
  } = $props();

  let rows = $derived(BenchesNow.of({ benches: feed.benches, sessions, now }));
  let uncounted = $derived(
    noActiveWorkspace ? 'No active workspace' : 'Agent sessions didn’t load',
  );
</script>

<HomeSection id="benches-title" title="Benches">
  {#snippet aside()}
    <a class="link" href="/benches">See all</a>
  {/snippet}
  {#if !feed.loaded && benchesWithoutWorkspace}
    <p class="note" role="status">No active workspace</p>
  {:else if !feed.loaded}
    <p class="note" role="status">
      Benches didn’t load.
      <a class="link" href="/benches">Open Benches</a>
    </p>
  {:else if rows.length === 0}
    <p class="note">
      No benches are paired yet.
      <a class="link" href="/settings/service-accounts">
        See how to pair one
      </a>
    </p>
  {:else}
    <ul class="benches">
      {#each rows as row (row.benchId)}
        <li data-bench={row.benchId}>
          <a class="row" href={`/benches/${encodeURIComponent(row.benchId)}`}>
            <span class="name">{row.name}</span>
            <BenchPresencePill kind={row.presence} />
            <span class="use">
              <span>CPU {row.cpu ?? '–'}</span>
              <span>Memory {row.memory ?? '–'}</span>
              <span>Disk {row.disk ?? '–'}</span>
            </span>
            {#if sessionsLoaded}
              <span class="agents">{BenchesNow.agentsLabel(row.agents)}</span>
            {:else}
              <span class="agents" title={uncounted}>–</span>
            {/if}
          </a>
        </li>
      {/each}
    </ul>
  {/if}
</HomeSection>

<style>
  .benches {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li + li {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--space-1) var(--space-3);
    align-items: center;
    min-height: var(--touch-target);
    padding: var(--density-row-block) var(--density-row-inline);
    color: inherit;
    text-decoration: none;
  }

  .row:hover {
    background: var(--faint);
  }

  .name {
    overflow-wrap: anywhere;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    color: var(--ink);
  }

  .use,
  .agents {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .use {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--space-3);
    font-family: var(--font-mono);
  }

  .agents {
    text-align: right;
  }

  .note {
    padding: var(--density-row-block) var(--density-row-inline);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .link {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
  }
</style>
