<script lang="ts">
  import type { BenchGauge } from '#lib/benches/bench-overview-view.ts';

  let { name, gauge }: { name: string; gauge: BenchGauge | null } = $props();

  const level = $derived(
    gauge === null
      ? 'none'
      : gauge.percent >= 90
        ? 'bad'
        : gauge.percent >= 75
          ? 'warn'
          : 'ok',
  );
</script>

<div class="gauge" data-level={level}>
  <div class="heading">
    <span class="name">{name}</span>
    <span class="value">
      {gauge === null ? 'No recent sample' : gauge.label}
    </span>
  </div>
  {#if gauge !== null}
    <div
      class="track"
      role="meter"
      aria-label={name}
      aria-valuemin="0"
      aria-valuemax="100"
      aria-valuenow={Math.round(gauge.percent)}
      aria-valuetext={`${gauge.label}, ${gauge.detail}`}
    >
      <div class="fill" style:width={`${gauge.percent}%`}></div>
    </div>
    <span class="detail">{gauge.detail}</span>
  {/if}
</div>

<style>
  .gauge {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
  }

  .heading {
    display: flex;
    justify-content: space-between;
    gap: var(--space-2);
    font-size: var(--font-size-sm);
  }

  .name {
    color: var(--ink-muted);
  }

  .value {
    font-family: var(--font-mono);
    font-weight: var(--font-weight-semibold);
  }

  .track {
    height: var(--space-2);
    overflow: hidden;
    border-radius: var(--radius-pill);
    background: var(--faint);
  }

  .fill {
    height: 100%;
    border-radius: var(--radius-pill);
    background: var(--ok);
  }

  .gauge[data-level='warn'] .fill {
    background: var(--warn);
  }

  .gauge[data-level='bad'] .fill {
    background: var(--bad);
  }

  .detail {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }
</style>
