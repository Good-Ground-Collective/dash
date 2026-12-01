<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import type { BenchHarnessMatrix } from '#lib/api/benches/harness-updates-contracts.ts';
  import { BenchHarnessView } from '#lib/benches/bench-harness-view.ts';

  let {
    benchId,
    benchName,
    matrix,
  }: { benchId: string; benchName: string; matrix: BenchHarnessMatrix } =
    $props();

  const view = $derived(new BenchHarnessView({ matrix }));
  const unfinished = $derived(view.hasUnfinishedUpdate);

  $effect(() => {
    if (!unfinished) {
      return;
    }
    const timer = setInterval(() => void invalidateAll(), 5000);
    return () => clearInterval(timer);
  });
</script>

<div class="block">
  <h3>Harnesses</h3>

  {#if view.rows.length === 0}
    <p class="muted">This bench hasn’t reported any harnesses yet.</p>
  {:else}
    <ul class="list" aria-label="Harnesses on {benchName}">
      {#each view.rows as row (row.id)}
        <li>
          <div class="summary">
            <span class="name">{row.name}</span>
            <code>{row.installedVersion}</code>
            <span class="tag" class:behind={row.behind}>
              {row.versionSummary}
            </span>
          </div>

          {#if row.canRequest}
            <form method="POST" action="?/update" use:enhance>
              <input type="hidden" name="benchId" value={benchId} />
              <input type="hidden" name="harnessId" value={row.id} />
              <button type="submit" class="auth-button quiet action">
                Update<span class="visually-hidden">
                  {row.name} on {benchName}
                </span>
              </button>
            </form>
          {/if}

          {#if row.update !== null}
            <p class="status" role="status">{row.update.label}</p>
            {#if row.update.detail !== null && row.update.detail !== ''}
              <pre class="detail">{row.update.detail}</pre>
            {/if}
          {/if}
        </li>
      {/each}
    </ul>

    {#if !view.canUpdate}
      <p class="muted">
        This bench wasn’t paired with permission to update harnesses, so Dash
        only shows their versions. Pair it again and approve updates to change
        that.
      </p>
    {/if}
  {/if}
</div>

<style>
  .block {
    display: grid;
    gap: var(--space-3);
  }

  h3 {
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-medium);
  }

  .muted {
    color: var(--ink-muted);
  }

  code {
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
  }

  .list {
    margin: 0;
    padding: 0;
    list-style: none;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    padding: var(--density-row-block) var(--density-row-inline);
  }

  li + li {
    border-top: var(--border-hairline) solid var(--line);
  }

  .summary {
    display: flex;
    flex: 1 1 12rem;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-2) var(--space-3);
    min-width: 0;
  }

  .name {
    font-weight: var(--font-weight-medium);
    overflow-wrap: anywhere;
  }

  .tag {
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .tag.behind {
    color: var(--warn);
  }

  .action {
    min-height: var(--touch-target);
  }

  .status {
    flex: 1 1 100%;
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .detail {
    flex: 1 1 100%;
    max-height: 10rem;
    margin: 0;
    padding: var(--space-3);
    overflow: auto;
    border-radius: var(--radius-control);
    background: var(--bad-surface);
    color: var(--bad);
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
