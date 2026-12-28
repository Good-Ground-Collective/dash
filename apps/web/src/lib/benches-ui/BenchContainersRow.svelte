<script lang="ts">
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';
  import type { TaskSandbox } from '#lib/api/benches/bench-state-contracts.ts';

  /** Whether a bench can run containers, as one row of a `<dl>`. A bench that doesn't report it has no row. */
  let { sandbox }: { sandbox: TaskSandbox | undefined } = $props();
</script>

{#if sandbox !== undefined}
  <div class="containers" class:blocked={!sandbox.ready}>
    <dt>Containers</dt>
    <dd>
      {#if !sandbox.ready}
        <AgentTonePill label="Blocked" tone="bad" />
        {#if sandbox.reason}
          <span class="reported">{sandbox.reason}</span>
        {/if}
      {:else if sandbox.runtime}
        <span class="reported">
          {sandbox.runtime.name}
          {sandbox.runtime.version}
        </span>
      {:else}
        <AgentTonePill label="Ready" tone="ok" />
      {/if}
    </dd>
  </div>
{/if}

<style>
  .containers {
    min-width: 0;
  }

  .blocked {
    grid-column: 1 / -1;
  }

  dt {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  dd {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    margin: 0;
  }

  .reported {
    min-width: 0;
    max-height: 6lh;
    overflow-y: auto;
    overflow-wrap: anywhere;
  }
</style>
