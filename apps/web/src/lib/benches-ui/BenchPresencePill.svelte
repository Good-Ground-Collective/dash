<script lang="ts">
  import {
    BenchPresence,
    type BenchPresenceKind,
  } from '#lib/benches/bench-presence.ts';

  let { kind }: { kind: BenchPresenceKind } = $props();
</script>

<span class="pill" data-presence={kind}>
  <span class="dot" aria-hidden="true"></span>
  {BenchPresence.label(kind)}
</span>

<style>
  .pill {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--faint);
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    white-space: nowrap;
  }

  .dot {
    width: var(--space-2);
    height: var(--space-2);
    border-radius: var(--radius-pill);
    background: currentcolor;
  }

  .pill[data-presence='online'] {
    background: var(--ok-surface);
    color: var(--ok);
  }

  .pill[data-presence='offline'] {
    background: var(--warn-surface);
    color: var(--warn);
  }
</style>
