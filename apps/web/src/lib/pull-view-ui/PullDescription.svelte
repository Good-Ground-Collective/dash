<script lang="ts">
  import PullPanel from '#lib/pull-view-ui/PullPanel.svelte';
  import RenderedBody from '#lib/pull-view-ui/RenderedBody.svelte';
  import type { PullView } from '#lib/pull-view/pull-view.ts';

  let { view }: { view: PullView } = $props();

  let description = $derived(view.description);
</script>

{#if description !== null}
  <PullPanel
    id="pull-description-title"
    panel="description"
    title="Description"
    firstOpenOf={description.pullId}
  >
    <div class="description">
      {#if description.bodyHtml.trim() === ''}
        <p class="empty">No description.</p>
      {:else}
        <RenderedBody
          cleanHtml={description.bodyHtml}
          label="the pull request description"
        />
      {/if}
    </div>
  </PullPanel>
{/if}

<style>
  .description {
    padding: var(--density-panel);
  }

  .empty {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }
</style>
