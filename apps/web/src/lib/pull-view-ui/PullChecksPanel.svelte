<script lang="ts">
  import { getCheckInspector } from '#lib/github-feed/check-modal/check-inspector.ts';
  import PullPanel from '#lib/pull-view-ui/PullPanel.svelte';
  import type { PullView } from '#lib/pull-view/pull-view.ts';

  let { view }: { view: PullView } = $props();

  const inspector = getCheckInspector();
  let checks = $derived(view.checks);
</script>

<PullPanel id="pull-checks-title" panel="checks" title="Checks">
  <div class="body">
    <p class="headline">{checks.headline}</p>

    {#if checks.counts.length > 0}
      <dl class="counts">
        {#each checks.counts as count (count.label)}
          <div>
            <dt>{count.label}</dt>
            <dd>{count.value}</dd>
          </div>
        {/each}
      </dl>
    {/if}

    <div class="actions">
      {#if checks.failing !== null}
        {@const set = checks.failing}
        <button
          type="button"
          class="action"
          onclick={(event) => inspector.openChecks(set, event.currentTarget)}
        >
          Show failing checks
        </button>
      {/if}
      <a class="action" href={view.checksUrl} target="_blank" rel="noreferrer">
        Checks on GitHub<span class="visually-hidden"> (opens GitHub)</span>
      </a>
    </div>
  </div>
</PullPanel>

<style>
  .body {
    display: grid;
    gap: var(--space-3);
    padding: var(--density-panel);
  }

  .headline {
    font-weight: var(--font-weight-medium);
  }

  .counts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 7rem), 1fr));
    gap: var(--space-3);
    margin: 0;
  }

  dt {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  dd {
    margin: 0;
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .action {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-weight: var(--font-weight-medium);
    text-decoration: none;
    cursor: pointer;
  }

  .action:hover {
    background: var(--faint);
  }

  .action:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }
</style>
