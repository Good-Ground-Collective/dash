<script lang="ts">
  import type { OverviewIncompleteEpic } from '#lib/objectives/overview/objective-overview-types.ts';

  let { notices }: { notices: OverviewIncompleteEpic[] } = $props();
</script>

{#each notices as epic (epic.id)}
  <p class="incomplete" role="status">{epic.notice}</p>
{/each}

<style>
  .incomplete {
    margin: var(--space-3) var(--space-4);
    padding: var(--space-3) var(--space-4);
    border: var(--border-hairline) dashed var(--warn);
    border-radius: var(--radius-control);
    background: var(--warn-surface);
    overflow-wrap: anywhere;
    font-size: var(--font-size-sm);
  }
</style>
