<script lang="ts">
  let { unmappedCount }: { unmappedCount: number } = $props();
</script>

<nav data-part="mapping-tabs" aria-label="Mapping views">
  <a
    data-part="mapping-tab"
    href="?tab=statuses"
    aria-current="page"
    data-sveltekit-noscroll
  >
    Statuses
    {#if unmappedCount > 0}
      <span data-part="mapping-tab-count">
        {unmappedCount}<span class="visually-hidden"> unmapped</span>
      </span>
    {/if}
  </a>
  <span data-part="mapping-tab" role="link" aria-disabled="true">Priority</span>
  <span data-part="mapping-tab" role="link" aria-disabled="true">Due date</span>
</nav>

<style>
  [data-part='mapping-tabs'] {
    display: flex;
    gap: var(--space-1);
    min-width: 0;
    border-bottom: var(--border-divider) solid var(--line-divider);
  }

  [data-part='mapping-tab'] {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border-bottom: 2px solid transparent;
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    text-decoration: none;
    white-space: nowrap;
  }

  [data-part='mapping-tab'][aria-current='page'] {
    border-bottom-color: var(--ink);
    color: var(--ink);
  }

  [data-part='mapping-tab'][aria-disabled='true'] {
    opacity: 0.55;
    cursor: not-allowed;
  }

  [data-part='mapping-tab-count'] {
    padding: 0 var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--warn-surface);
    color: var(--warn);
    font-size: var(--font-size-xs);
  }
</style>
