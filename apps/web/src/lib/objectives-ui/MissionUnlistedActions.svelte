<script lang="ts">
  import type { MissionUnlistedItem } from '#lib/objectives/mission/mission-rows.ts';

  let { items }: { items: MissionUnlistedItem[] } = $props();
</script>

{#if items.length > 0}
  <ul class="unlisted" aria-label="Actions Dash has no words for">
    {#each items as item (item.id)}
      <li class="step" data-action={item.action}>
        <span class="text">{item.reference}</span>
        <span class="title">{item.title}</span>
        {#if item.pullReference !== null}
          <span class="pull">{item.pullReference}</span>
        {/if}
        <code class="action">{item.action}</code>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .unlisted {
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
    font-family: var(--font-mono);
    color: var(--ink-muted);
    overflow-wrap: anywhere;
  }

  .title {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .pull {
    font-family: var(--font-mono);
    color: var(--ink-muted);
  }

  .action {
    margin-left: auto;
    font-family: var(--font-mono);
    overflow-wrap: anywhere;
    color: var(--ink-muted);
  }
</style>
