<script lang="ts">
  import Chip from '#lib/objectives-ui/Chip.svelte';
</script>

<li aria-label="Sandboxed container">
  <span class="name">Sandboxed container</span>
  <div class="standing">
    <Chip tone="neutral">Planned</Chip>
  </div>
</li>

<style>
  li {
    display: grid;
    gap: var(--space-1);
    padding: var(--space-2) 0;
    color: var(--ink-muted);
  }

  .name {
    font-weight: var(--font-weight-medium);
  }

  .standing {
    display: flex;
    justify-content: space-between;
  }
</style>
