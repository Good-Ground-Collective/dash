<script lang="ts">
  import type { BenchToolingMark } from '#lib/benches/tooling/bench-tooling-view.ts';

  let { mark }: { mark: BenchToolingMark } = $props();

  const label = $derived(
    mark === 'behind'
      ? 'Behind'
      : mark === 'current'
        ? 'Latest'
        : mark === 'unknown'
          ? 'Not compared'
          : 'For information',
  );
</script>

<span class="pill" data-mark={mark}>{label}</span>

<style>
  .pill {
    display: inline-flex;
    align-items: center;
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--faint);
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    white-space: nowrap;
  }

  .pill[data-mark='current'] {
    background: var(--ok-surface);
    color: var(--ok);
  }

  .pill[data-mark='behind'] {
    background: var(--warn-surface);
    color: var(--warn);
  }
</style>
