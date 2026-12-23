<script lang="ts">
  import type { Snippet } from 'svelte';

  /** One card of an agent page, named for assistive technology and headed when it has a title. */
  let {
    label,
    title,
    children,
  }: {
    label: string;
    title?: string;
    children: Snippet;
  } = $props();
</script>

<section class="panel" aria-label={label}>
  {#if title !== undefined}
    <h2>{title}</h2>
  {/if}
  {@render children()}
</section>

<style>
  .panel {
    display: grid;
    gap: var(--space-3);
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
