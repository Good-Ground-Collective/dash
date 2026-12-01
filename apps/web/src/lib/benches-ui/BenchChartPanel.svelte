<script lang="ts">
  import {
    BenchCharts,
    type BenchChart,
  } from '#lib/benches/charts/bench-charts.ts';
  import { ChartPath } from '#lib/benches/charts/chart-path.ts';
  import { ChartTimeAxis } from '#lib/benches/charts/chart-time-axis.ts';

  let {
    chart,
    from,
    to,
  }: {
    chart: BenchChart;
    /** The start of the range, in milliseconds since the epoch. */
    from: number;
    to: number;
  } = $props();

  const width = 600;
  const height = 160;

  const drawn = $derived(
    new ChartPath({ chart, from, to, width, height }).drawn,
  );
  const timeLabels = $derived(new ChartTimeAxis({ from, to }).labels);
  const titleId = $derived(`chart-${chart.id}-title`);
  const summary = $derived(
    drawn.lines
      .map((line) =>
        line.latest === null
          ? `${line.label}: no samples`
          : `${line.label}: ${BenchCharts.valueLabel({ unit: chart.unit, value: line.latest })} now`,
      )
      .join('; '),
  );
  const hasPoints = $derived(
    chart.lines.some((line) => line.points.length > 0),
  );
</script>

<figure class="chart" data-chart={chart.id} aria-labelledby={titleId}>
  <figcaption>
    <h3 id={titleId}>{chart.title}</h3>
    <ul class="legend">
      {#each drawn.lines as line (line.label)}
        <li data-tone={line.tone}>
          <span class="swatch" aria-hidden="true"></span>
          {line.label}
        </li>
      {/each}
    </ul>
  </figcaption>

  {#if !hasPoints}
    <p class="empty">No samples in this range.</p>
  {:else}
    <div class="plot">
      <span class="top">
        {BenchCharts.valueLabel({ unit: chart.unit, value: drawn.top })}
      </span>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${chart.title}. ${summary}`}
      >
        <line class="floor" x1="0" y1={height} x2={width} y2={height} />
        {#each drawn.lines as line (line.label)}
          <path class="line" data-tone={line.tone} d={line.path} />
        {/each}
      </svg>
      <span class="bottom">0</span>
      <span class="axis" data-axis="time">
        {#each timeLabels as label, index (index)}
          <span>{label}</span>
        {/each}
      </span>
    </div>
  {/if}
</figure>

<style>
  .chart {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
    margin: 0;
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
  }

  figcaption {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-1) var(--space-3);
  }

  h3 {
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .swatch {
    display: inline-block;
    width: var(--space-3);
    height: var(--space-1);
    margin-right: var(--space-1);
    vertical-align: middle;
    border-radius: var(--radius-pill);
    background: var(--char-blue-fg);
  }

  [data-tone='secondary'] .swatch {
    background: var(--char-violet-fg);
  }

  .plot {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-rows: 1fr auto;
    column-gap: var(--space-2);
    font-family: var(--font-mono);
    font-size: var(--font-size-2xs);
    color: var(--ink-muted);
  }

  .top {
    grid-column: 1;
    grid-row: 1;
    align-self: start;
  }

  .bottom {
    grid-column: 1;
    grid-row: 1;
    align-self: end;
    text-align: right;
  }

  .axis {
    grid-column: 2;
    grid-row: 2;
    display: flex;
    justify-content: space-between;
    padding-top: var(--space-1);
  }

  svg {
    grid-column: 2;
    grid-row: 1;
    width: 100%;
    height: 10rem;
    overflow: visible;
  }

  .floor {
    stroke: var(--line);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }

  .line {
    fill: none;
    stroke: var(--char-blue-fg);
    stroke-width: 2;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }

  .line[data-tone='secondary'] {
    stroke: var(--char-violet-fg);
  }

  .empty {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }
</style>
