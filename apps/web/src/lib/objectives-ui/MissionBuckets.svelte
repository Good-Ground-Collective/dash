<script lang="ts">
  import type { MissionBucket } from '#lib/objectives/mission/mission-rows.ts';

  let { buckets }: { buckets: MissionBucket[] } = $props();
</script>

<ul class="buckets" aria-label="Tickets by state">
  {#each buckets as bucket (bucket.key)}
    <li class="bucket" data-bucket={bucket.key} data-tone={bucket.tone}>
      <span class="tally">{bucket.count}</span>
      <span class="what">{bucket.label}</span>
    </li>
  {/each}
</ul>

<style>
  .buckets {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(6rem, 1fr));
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .bucket {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
    padding: var(--space-2) var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
  }

  .bucket[data-bucket='awaitingHuman'] {
    border-color: var(--warn);
    color: var(--warn);
  }

  .bucket[data-bucket='done'] {
    border-color: var(--ok);
    color: var(--ok);
  }

  .bucket[data-bucket='blocked'] {
    color: var(--ink-muted);
  }

  .tally {
    font-family: var(--font-display);
    font-size: var(--font-size-xl);
    font-weight: var(--font-weight-semibold);
    line-height: var(--line-height-tight);
    font-variant-numeric: tabular-nums;
  }

  .what {
    font-size: var(--font-size-xs);
    overflow-wrap: anywhere;
  }
</style>
