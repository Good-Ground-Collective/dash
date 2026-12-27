<script lang="ts">
  import type { Snippet } from 'svelte';

  let { children }: { children: Snippet } = $props();

  const titleId = $props.id();
</script>

<section class="panel" data-part="webhooks-panel" aria-labelledby={titleId}>
  <h2 id={titleId} data-part="webhooks-title">Webhooks</h2>
  {@render children()}
</section>

<style>
  .panel {
    display: grid;
    gap: var(--space-4);
    min-width: 0;
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }
</style>
