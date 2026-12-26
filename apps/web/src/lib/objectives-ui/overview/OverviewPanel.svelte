<script lang="ts">
  import type { Snippet } from 'svelte';
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';

  /** One surface of the Overview: a named region when it has a heading, else a padded card. */
  let {
    heading,
    part,
    children,
  }: {
    heading?: { id: string; title: string; count?: number };
    part?: string;
    children: Snippet;
  } = $props();
</script>

{#if heading === undefined}
  <div class="panel card">{@render children()}</div>
{:else}
  <section class="panel" aria-labelledby={heading.id} data-part={part}>
    <h2>
      <span id={heading.id}>{heading.title}</span>
      {#if heading.count !== undefined}
        <AgentTonePill label={String(heading.count)} tone="muted" />
      {/if}
    </h2>
    {@render children()}
  </section>
{/if}

<style>
  .panel {
    min-width: 0;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .card {
    padding: var(--space-4);
  }

  h2 {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
    border-bottom: var(--border-divider) solid var(--line-divider);
    font-family: var(--font-display);
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }
</style>
