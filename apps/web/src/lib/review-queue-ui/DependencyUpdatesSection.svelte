<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { FeedRow } from '#lib/github-feed/feed-rows.ts';

  let {
    rows,
    open = $bindable(false),
    row,
  }: {
    rows: FeedRow[];
    /** Whether the section is expanded. The queue's keys only reach its rows while it is. */
    open?: boolean;
    row: Snippet<[FeedRow]>;
  } = $props();
</script>

<details class="updates" bind:open>
  <summary>
    <svg
      class="chevron"
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M6 3.5 10.5 8 6 12.5" />
    </svg>
    <span class="title">Dependency updates</span>
    <span class="count">
      {rows.length}<span class="visually-hidden"> in total</span>
    </span>
  </summary>
  <ul>
    {#each rows as item (item.id)}
      {@render row(item)}
    {/each}
  </ul>
</details>

<style>
  .updates {
    min-width: 0;
  }

  summary {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch-target);
    margin-bottom: calc(var(--space-2) - (var(--touch-target) - 1.5rem) / 2);
    list-style: none;
    cursor: pointer;
  }

  summary::-webkit-details-marker {
    display: none;
  }

  summary:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  .chevron {
    flex: none;
    width: 1rem;
    height: 1rem;
    fill: none;
    stroke: var(--ink-muted);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  @media (prefers-reduced-motion: no-preference) {
    .chevron {
      transition: transform 0.15s ease;
    }
  }

  details[open] > summary .chevron {
    transform: rotate(90deg);
  }

  .title {
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
    line-height: var(--line-height-tight);
  }

  .count {
    padding: 0 var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--faint);
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-medium);
  }

  ul {
    margin: 0;
    padding: 0;
    overflow: hidden;
    list-style: none;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }
</style>
