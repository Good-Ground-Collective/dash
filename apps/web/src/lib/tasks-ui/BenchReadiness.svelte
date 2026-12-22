<script lang="ts">
  import type { TaskBench } from '#lib/api/tasks/task-contracts.ts';
  import { TaskReadiness } from '#lib/tasks/task-readiness.ts';

  let { bench }: { bench: TaskBench } = $props();

  const readiness = $derived(TaskReadiness.of(bench));
</script>

<span class="readiness">
  <span class="presence" class:online={bench.online}>
    {readiness.presence}
  </span>
  <span class="label" class:ready={readiness.ready}>{readiness.label}</span>
</span>

<style>
  .readiness {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .online,
  .ready {
    color: var(--ok);
  }
</style>
