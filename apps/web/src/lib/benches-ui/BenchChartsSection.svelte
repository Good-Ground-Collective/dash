<script lang="ts">
  import type { BenchMetricSeries } from '#lib/api/benches/bench-state-contracts.ts';
  import type { BenchReads } from '#lib/api/benches/http-benches.ts';
  import {
    type BenchChartRangeId,
    BenchChartRanges,
  } from '#lib/benches/charts/bench-chart-ranges.ts';
  import { BenchCharts } from '#lib/benches/charts/bench-charts.ts';
  import BenchChartPanel from '#lib/benches-ui/BenchChartPanel.svelte';

  let {
    benchId,
    reads,
    refreshKey,
    memoryTotalBytes,
    diskTotalBytes,
  }: {
    benchId: string;
    reads: Pick<BenchReads, 'metrics'>;
    /** Changes whenever the bench reports, so the charts read again and follow it. */
    refreshKey: string | null;
    memoryTotalBytes: number | null;
    diskTotalBytes: number | null;
  } = $props();

  type Loaded = {
    status: 'loaded';
    series: BenchMetricSeries;
    from: number;
    to: number;
  };
  type Reading = Loaded | { status: 'loading' } | { status: 'failed' };

  let rangeId = $state<BenchChartRangeId>(BenchChartRanges.DEFAULT);
  let reading = $state<Reading>({ status: 'loading' });
  let latestRequest = 0;

  const charts = $derived(
    reading.status === 'loaded'
      ? new BenchCharts({
          series: reading.series,
          memoryTotalBytes,
          diskTotalBytes,
        }).charts
      : [],
  );

  $effect(() => {
    void refreshKey;
    const range = BenchChartRanges.window({ id: rangeId, now: new Date() });
    latestRequest += 1;
    const request = latestRequest;

    reads
      .metrics({ benchId, from: range.from, to: range.to })
      .then((series) => {
        if (request !== latestRequest) return;
        reading = {
          status: 'loaded',
          series,
          from: range.from.getTime(),
          to: range.to.getTime(),
        };
      })
      .catch(() => {
        if (request !== latestRequest) return;
        reading = { status: 'failed' };
      });
  });

  const rangeNote = $derived(
    rangeId === '1h' ||
      rangeId === '6h' ||
      rangeId === '24h' ||
      rangeId === '48h'
      ? 'Every sample.'
      : 'Averages over 5-minute windows beyond the last 48 hours.',
  );
</script>

<section class="charts" aria-labelledby="charts-title">
  <header>
    <h2 id="charts-title">Utilisation</h2>
    <div class="ranges" role="group" aria-label="Chart range">
      {#each BenchChartRanges.OPTIONS as option (option.id)}
        <button
          type="button"
          class="range"
          aria-pressed={rangeId === option.id}
          onclick={() => {
            rangeId = option.id;
            reading = { status: 'loading' };
          }}
        >
          {option.label}
        </button>
      {/each}
    </div>
  </header>
  <p class="note">{rangeNote}</p>

  {#if reading.status === 'failed'}
    <p class="notice" role="status">
      Mission Control didn’t send the measurements. Pick the range again to try
      again.
    </p>
  {:else if reading.status === 'loading'}
    <p class="note" role="status">Loading measurements…</p>
  {:else}
    <div class="grid">
      {#each charts as chart (chart.id)}
        <BenchChartPanel {chart} from={reading.from} to={reading.to} />
      {/each}
    </div>
  {/if}
</section>

<style>
  .charts {
    display: grid;
    gap: var(--space-3);
    min-width: 0;
  }

  header {
    display: grid;
    gap: var(--space-3);
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    line-height: var(--line-height-tight);
  }

  .ranges {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .range {
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    cursor: pointer;
  }

  .range[aria-pressed='true'] {
    border-color: var(--ink);
    background: var(--ink);
    color: var(--bg);
    font-weight: var(--font-weight-medium);
  }

  .note {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .notice {
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-control);
    background: var(--warn-surface);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr));
    gap: var(--space-4);
  }
</style>
