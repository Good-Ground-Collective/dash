<script lang="ts">
  import type { BenchReads } from '#lib/api/benches/http-benches.ts';
  import {
    type BenchChartRangeId,
    BenchChartRanges,
  } from '#lib/benches/charts/bench-chart-ranges.ts';
  import {
    BenchChartReader,
    type BenchChartReading,
  } from '#lib/benches/charts/bench-chart-reader.ts';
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

  let rangeId = $state<BenchChartRangeId>(BenchChartRanges.DEFAULT);
  let attempt = $state(0);
  let reading = $state<BenchChartReading>({ status: 'loading' });

  const reader = $derived(
    new BenchChartReader({
      benchId,
      reads,
      onChange: (next) => {
        reading = next;
      },
    }),
  );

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
    reader.request({ rangeId, attempt, now: new Date() });
  });

  const rangeNote = $derived(
    BenchChartRanges.isRollupRange(rangeId)
      ? 'Averages over 5-minute windows beyond the last 48 hours.'
      : 'Every sample.',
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
            attempt += 1;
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
