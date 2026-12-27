<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { PillState } from '#lib/connections/connection-states.ts';
  import ConnectionPill from '#lib/connections-ui/ConnectionPill.svelte';

  let {
    pill,
    name,
    detail,
    action,
  }: {
    pill: PillState;
    name: string;
    detail: string | null;
    /** The row's button or link, on the right. */
    action?: Snippet;
  } = $props();
</script>

<li data-part="webhook-row">
  <ConnectionPill state={pill} />
  <div class="who" data-part="webhook-who">
    <span class="name" data-part="webhook-name">{name}</span>
    {#if detail !== null}
      <span class="detail" data-part="webhook-detail">{detail}</span>
    {/if}
  </div>
  {#if action}
    <div class="action" data-part="webhook-action">{@render action()}</div>
  {/if}
</li>

<style>
  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    padding: var(--density-row-block) var(--density-row-inline);
  }

  li + :global(li) {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .who {
    display: grid;
    flex: 1 1 10rem;
    gap: 2px;
    min-width: 0;
  }

  .name,
  .detail {
    overflow-wrap: anywhere;
  }

  .name {
    font-weight: var(--font-weight-medium);
  }

  .detail {
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .action {
    margin-left: auto;
  }
</style>
