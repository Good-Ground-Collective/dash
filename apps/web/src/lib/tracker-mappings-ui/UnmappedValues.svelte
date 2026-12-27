<script lang="ts">
  import Chip from '#lib/objectives-ui/Chip.svelte';

  let { values }: { values: string[] } = $props();
</script>

{#if values.length > 0}
  <div data-part="unmapped">
    <Chip tone="warn">{values.length} unmapped</Chip>
    <span data-part="unmapped-values">{values.join(', ')}</span>
  </div>
{/if}

<style>
  [data-part='unmapped'] {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
  }

  [data-part='unmapped-values'] {
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }
</style>
