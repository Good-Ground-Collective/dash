<script lang="ts">
  import PageTitle from '#lib/shell/PageTitle.svelte';
  import { onMount, untrack } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import { HttpBenchSettings } from '#lib/api/benches/bench-settings.ts';
  import { HttpBenches } from '#lib/api/benches/http-benches.ts';
  import { BenchHarnessView } from '#lib/benches/harnesses/bench-harness-view.ts';
  import { HarnessMatrix } from '#lib/benches/harnesses/harness-matrix.ts';
  import { LiveBenches } from '#lib/benches/live-benches.ts';
  import BenchCard from '#lib/benches-ui/BenchCard.svelte';
  import HarnessMatrixTable from '#lib/benches-ui/HarnessMatrixTable.svelte';
  import HarnessUpdateControl from '#lib/benches-ui/HarnessUpdateControl.svelte';
  import HarnessUpdateRefresh from '#lib/benches-ui/HarnessUpdateRefresh.svelte';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import HomeSection from '#lib/home-ui/HomeSection.svelte';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  const feed = new LiveBenches({
    initial: untrack(() =>
      data.benches.status === 'loaded' ? data.benches.benches : [],
    ),
    loaded: untrack(() => data.benches.status === 'loaded'),
    stream: getLiveEventStream(),
    reads: HttpBenches.inBrowser({ baseUrl: API_BASE_URL }),
    settings: HttpBenchSettings.inBrowser({ baseUrl: API_BASE_URL }),
  });

  let now = $state(new Date());
  const benches = $derived(feed.benches);
  const updates = $derived(
    new BenchHarnessView({ matrices: data.harnessUpdates, now }),
  );
  const matrix = $derived(
    new HarnessMatrix({
      benches: benches.map(({ state }) => state),
      latestVersions: updates.latestVersions,
    }),
  );
  const updateMessage = $derived(form?.harnessUpdate?.message ?? null);

  onMount(() => {
    const stopFollowing = feed.start();
    const stopClock = new ClockRefresh({
      refresh: () => {
        now = new Date();
      },
      intervalMs: 30_000,
    }).start();
    return () => {
      stopFollowing();
      stopClock();
    };
  });
</script>

<PageTitle title="Benches" />

<section class="benches" aria-labelledby="benches-title">
  <header class="intro">
    <h1 id="benches-title">Benches</h1>
    <p class="muted">
      The machines your agents run on: whether each is up, how busy it is, what
      is running and which harness versions it has, with an Update button for a
      bench you let Dash update. Updating as benches report.
    </p>
  </header>

  {#if data.benches.status === 'no-active-workspace'}
    <p class="empty" role="status">No active workspace</p>
  {:else if !feed.loaded}
    <div class="notice" role="status">
      <p class="title">Benches didn’t load</p>
      <p class="body">
        Mission Control didn’t send them. Reload to try again; the rest of Dash
        still works.
      </p>
    </div>
  {:else if benches.length === 0}
    <p class="empty">
      You have no benches yet. Create a bench under
      <a href="/settings/service-accounts">Service accounts</a>, and it appears
      here once its daemon reports.
    </p>
  {:else}
    <ul class="cards" aria-label="Benches">
      {#each benches as overview (overview.state.benchId)}
        <li>
          <BenchCard
            {overview}
            {now}
            behind={data.tooling[overview.state.benchId]?.behind === true}
          />
        </li>
      {/each}
    </ul>

    <HomeSection id="matrix-title" title="Harness versions">
      {#snippet aside()}Installed on each bench{/snippet}
      <HarnessMatrixTable {matrix} label="Harness versions on each bench">
        {#snippet update(cell)}
          <HarnessUpdateControl
            {cell}
            control={updates.control({
              benchId: cell.benchId,
              harnessId: cell.harnessId,
              status: cell.status,
            })}
            message={form?.harnessUpdate?.benchId === cell.benchId &&
            form?.harnessUpdate?.harnessId === cell.harnessId
              ? updateMessage
              : null}
          />
        {/snippet}
      </HarnessMatrixTable>
      {#if updateMessage !== null && form?.harnessUpdate?.benchId === null}
        <p class="auth-error" role="alert">{updateMessage}</p>
      {/if}
    </HomeSection>
    <HarnessUpdateRefresh
      unfinished={updates.hasUnfinishedUpdate}
      installedVersions={matrix.installedVersions}
    />
  {/if}
</section>

<style>
  .benches {
    display: grid;
    gap: var(--space-5);
    min-width: 0;
  }

  .intro {
    display: grid;
    gap: var(--space-1);
  }

  h1 {
    font-family: var(--font-display);
    font-size: var(--font-size-xl);
    font-weight: var(--font-weight-semibold);
    letter-spacing: -0.015em;
    line-height: var(--line-height-tight);
  }

  .muted,
  .empty {
    color: var(--ink-muted);
  }

  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 20rem), 1fr));
    gap: var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .notice {
    display: grid;
    gap: var(--space-1);
    padding: var(--space-4);
    border-radius: var(--radius-control);
    background: var(--warn-surface);
  }

  .title {
    font-weight: var(--font-weight-medium);
    color: var(--warn);
  }

  .body {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }
</style>
