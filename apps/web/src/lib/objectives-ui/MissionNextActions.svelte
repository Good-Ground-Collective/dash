<script lang="ts">
  import type { MissionNextAction } from '#lib/objectives/mission/mission-rows.ts';

  let { next }: { next: MissionNextAction[] } = $props();
</script>

{#if next.length > 0}
  <ul class="next" aria-label="Next, on its own">
    {#each next as action (action.action)}
      {#each action.items as item (item.text)}
        <li class="step" data-action={action.action}>
          <span class="text">{item.text}</span>
          <span class="title">{item.title}</span>
        </li>
      {:else}
        <li class="step" data-action={action.action}>
          <span class="text">{action.label}</span>
        </li>
      {/each}
    {/each}
  </ul>
{/if}

<style>
  .next {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    overflow: hidden;
  }

  .step {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1) var(--space-3);
    padding: var(--space-2) var(--space-3);
    font-size: var(--font-size-sm);
  }

  .step + .step {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .text {
    font-weight: var(--font-weight-semibold);
    white-space: nowrap;
  }

  .title {
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--ink-muted);
  }
</style>
