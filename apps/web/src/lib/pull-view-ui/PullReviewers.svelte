<script lang="ts">
  import PullPanel from '#lib/pull-view-ui/PullPanel.svelte';
  import type { PullView } from '#lib/pull-view/pull-view.ts';

  let { view }: { view: PullView } = $props();

  let reviewers = $derived(view.reviewers);
</script>

{#if reviewers !== null}
  <PullPanel id="pull-reviewers-title" panel="reviewers" title="Reviewers">
    {#if reviewers.length === 0}
      <p class="empty">No reviewers are requested and nobody has reviewed.</p>
    {:else}
      <ul class="reviewers">
        {#each reviewers as reviewer (`${reviewer.kind}:${reviewer.name}:${reviewer.stateLabel ?? ''}`)}
          <li>
            <span class="name">{reviewer.name}</span>
            {#if reviewer.kind === 'team'}<span class="kind">team</span>{/if}
            {#if reviewer.bot}<span class="kind">bot</span>{/if}
            <span class="state {reviewer.tone}">
              {reviewer.stateLabel ?? 'Requested'}
            </span>
          </li>
        {/each}
      </ul>
    {/if}
  </PullPanel>
{/if}

<style>
  .empty {
    padding: var(--density-row-block) var(--density-row-inline);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .reviewers {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--density-row-block) var(--density-row-inline);
  }

  li:not(:first-child) {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .name {
    overflow-wrap: anywhere;
  }

  .kind {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .state {
    margin-left: auto;
    padding: 2px var(--space-2);
    border-radius: var(--radius-pill);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-medium);
    background: var(--faint);
    color: var(--ink-muted);
  }

  .state.ok {
    background: var(--ok-surface);
    color: var(--ok);
  }

  .state.warn {
    background: var(--warn-surface);
    color: var(--warn);
  }
</style>
