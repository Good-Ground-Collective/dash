<script lang="ts">
  import {
    FiveHourReading,
    type FiveHourUsage,
  } from '#lib/agent-profiles/five-hour-reading.ts';

  let {
    label,
    usage,
    timeZone,
  }: {
    /** The token the meter belongs to, which names it. */
    label: string;
    usage: FiveHourUsage;
    timeZone: string;
  } = $props();

  const resets = $derived(
    usage.resetsAt === null
      ? null
      : FiveHourReading.resetLabel(usage.resetsAt, timeZone),
  );
</script>

<div class="meter" data-tone={usage.tone}>
  <div class="heading">
    <span class="muted">5-hour</span>
    {#if usage.percent !== null}
      <span class="value">{usage.percent}%</span>
    {/if}
  </div>
  {#if usage.percent !== null}
    <div
      class="track"
      role="meter"
      aria-label={`5-hour usage of ${label}`}
      aria-valuemin="0"
      aria-valuemax="100"
      aria-valuenow={usage.percent}
      aria-valuetext={resets === null
        ? `${usage.percent}%`
        : `${usage.percent}%, ${resets}`}
    >
      <div class="fill" style:width={`${usage.percent}%`}></div>
    </div>
  {/if}
  {#if resets !== null}
    <span class="detail muted">{resets}</span>
  {/if}
</div>

<style>
  .meter {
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

  .muted {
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

  .meter[data-tone='warn'] .fill {
    background: var(--warn);
  }

  .meter[data-tone='bad'] .fill {
    background: var(--bad);
  }

  .detail {
    font-size: var(--font-size-xs);
  }
</style>
