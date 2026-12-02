<script lang="ts">
  import type { BenchProcess } from '#lib/api/benches/bench-state-contracts.ts';
  import { BenchFormat } from '#lib/benches/bench-format.ts';
  import { BenchProcessState } from '#lib/benches/bench-process-state.ts';

  let {
    benchName,
    processes,
  }: { benchName: string; processes: readonly BenchProcess[] | null } =
    $props();
</script>

{#if processes === null}
  <p class="empty">This bench hasn’t reported its watched processes yet.</p>
{:else if processes.length === 0}
  <p class="empty">This bench watches no processes.</p>
{:else}
  <ul class="list" aria-label={`Watched processes on ${benchName}`}>
    {#each processes as process (process.name)}
      <li data-running={BenchProcessState.isRunning(process)}>
        <code class="name">{process.name}</code>
        <span class="state">
          {BenchProcessState.label(process)}
        </span>
        {#if BenchProcessState.isRunning(process)}
          <span class="usage">
            {process.cpuPercent.toFixed(1)}% of a core ·
            {BenchFormat.bytes(process.memoryBytes)}
          </span>
        {/if}
      </li>
    {/each}
  </ul>
{/if}

<style>
  .empty {
    padding: var(--density-row-block) var(--density-row-inline);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .list {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1) var(--space-3);
    padding: var(--density-row-block) var(--density-row-inline);
  }

  li + li {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .name {
    flex: 1 1 8rem;
    min-width: 0;
    overflow-wrap: anywhere;
    font-weight: var(--font-weight-medium);
  }

  .state {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  li[data-running='true'] .state {
    color: var(--ok);
    font-weight: var(--font-weight-semibold);
  }

  .usage {
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }
</style>
