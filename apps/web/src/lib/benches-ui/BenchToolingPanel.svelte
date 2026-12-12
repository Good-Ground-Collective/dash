<script lang="ts">
  import type { BenchTooling } from '#lib/api/benches/bench-tooling-contracts.ts';
  import type { BenchHarnessView } from '#lib/benches/harnesses/bench-harness-view.ts';
  import { BenchToolingView } from '#lib/benches/tooling/bench-tooling-view.ts';
  import BenchUpdateAction from '#lib/benches-ui/BenchUpdateAction.svelte';
  import ToolingMarkPill from '#lib/benches-ui/ToolingMarkPill.svelte';

  let {
    benchId,
    benchName,
    tooling,
    updates,
    message,
  }: {
    benchId: string;
    benchName: string;
    /** `null` when Mission Control didn't send this bench's versions. */
    tooling: BenchTooling | null;
    updates: BenchHarnessView;
    /** What the last update asked for on this page was refused with, and for which update. */
    message: { harnessId: string | null; text: string } | null;
  } = $props();

  const rows = $derived(
    tooling === null ? [] : new BenchToolingView({ tooling }).rows,
  );
  const canUpdate = $derived(updates.canUpdate(benchId));
  const actionMessage = (actionId: string): string | null =>
    message?.harnessId === actionId ? message.text : null;
</script>

{#if tooling === null}
  <p class="empty">
    Mission Control didn’t send this bench’s daemon and plugin versions. Reload
    to try again.
  </p>
{:else}
  <ul class="tools" aria-label={`Daemon and plugin versions on ${benchName}`}>
    {#each rows as row (row.id)}
      <li data-tool={row.id} data-mark={row.mark}>
        <span class="name">{row.name}</span>
        <span class="versions">
          <span>
            Installed
            <code>{row.installedVersion ?? 'not reported'}</code>
          </span>
          {#if row.mark !== 'information'}
            <span>
              Latest <code>{row.latestVersion ?? 'unknown'}</code>
            </span>
          {/if}
        </span>
        <ToolingMarkPill mark={row.mark} />
      </li>
    {/each}
  </ul>
{/if}

{#if canUpdate === null}
  <p class="empty">
    Mission Control didn’t send whether {benchName} can be updated. Reload to try
    again.
  </p>
{:else if canUpdate}
  <div class="actions">
    <BenchUpdateAction
      {benchId}
      actionId="bench-daemon"
      trigger="Update the bench daemon now"
      title={`Update the bench daemon on ${benchName}?`}
      description={`The daemon will restart on ${benchName} to finish the update, and it reports again once it is back.`}
      confirm="Update and restart"
      control={updates.action({ benchId, actionId: 'bench-daemon' })}
      message={actionMessage('bench-daemon')}
    />
    <BenchUpdateAction
      {benchId}
      actionId="claude-plugins"
      trigger="Update Claude Code plugins"
      title={`Update the Claude Code plugins on ${benchName}?`}
      description="Dash asks the bench to update the flight-rules and dash-heartbeats plugins now, without waiting for agents to finish. Running sessions keep the old plugins until they restart."
      confirm="Update plugins"
      control={updates.action({ benchId, actionId: 'claude-plugins' })}
      message={actionMessage('claude-plugins')}
    />
  </div>
{/if}

<style>
  .empty {
    padding: var(--density-row-block) var(--density-row-inline);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .tools {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-4);
    padding: var(--density-row-block) var(--density-row-inline);
    border-top: var(--border-hairline) solid var(--line);
  }

  li:first-child {
    border-top: 0;
  }

  .name {
    flex: 1 1 8rem;
    font-weight: var(--font-weight-medium);
    overflow-wrap: anywhere;
  }

  .versions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .actions {
    display: grid;
    gap: var(--space-3);
    padding: var(--density-panel);
    border-top: var(--border-hairline) solid var(--line);
  }
</style>
