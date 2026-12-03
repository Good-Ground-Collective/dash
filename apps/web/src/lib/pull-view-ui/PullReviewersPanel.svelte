<script lang="ts">
  import HomeSection from '#lib/home-ui/HomeSection.svelte';
  import type { PullView } from '#lib/pull-view/pull-view.ts';

  let { view }: { view: PullView } = $props();
</script>

<HomeSection id="pull-reviewers-title" title="Requested reviewers">
  {#if view.reviewers.length === 0}
    <p class="empty">No reviewers are requested.</p>
  {:else}
    <ul class="reviewers">
      {#each view.reviewers as reviewer (`${reviewer.kind}:${reviewer.name}`)}
        <li>
          {reviewer.name}
          {#if reviewer.kind === 'team'}<span class="kind">team</span>{/if}
        </li>
      {/each}
    </ul>
  {/if}
</HomeSection>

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
    padding: var(--density-row-block) var(--density-row-inline);
    overflow-wrap: anywhere;
  }

  li:not(:first-child) {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .kind {
    margin-left: var(--space-1);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }
</style>
