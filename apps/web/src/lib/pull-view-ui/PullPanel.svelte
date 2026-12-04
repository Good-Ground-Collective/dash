<script lang="ts">
  import type { Snippet } from 'svelte';
  import {
    BrowserPullPanelMemory,
    type PullPanelId,
  } from '#lib/pull-view/browser-pull-panel-memory.ts';

  let {
    id,
    panel,
    title,
    firstOpenOf,
    children,
  }: {
    /** Names the heading, so the section is a region labelled by its title. */
    id: string;
    panel: PullPanelId;
    title: string;
    /** The pull request whose first open on this device shows this panel expanded whatever was remembered, so what the pull request does is always seen. */
    firstOpenOf?: string;
    children: Snippet;
  } = $props();

  let expanded = $state(true);

  $effect(() => {
    const memory = new BrowserPullPanelMemory();
    const unseen =
      firstOpenOf !== undefined && !memory.hasOpened(firstOpenOf)
        ? firstOpenOf
        : null;
    expanded = unseen !== null || !memory.collapsedPanels().includes(panel);
    if (unseen !== null) {
      memory.markOpened(unseen);
    }
  });

  function toggle(): void {
    expanded = !expanded;
    new BrowserPullPanelMemory().setCollapsed({ panel, collapsed: !expanded });
  }
</script>

<section class="section" aria-labelledby={id}>
  <h2 class="heading">
    <button
      type="button"
      class="toggle"
      class:open={expanded}
      {id}
      aria-expanded={expanded}
      aria-controls={`${id}-content`}
      onclick={toggle}
    >
      <span class="title">{title}</span>
      <svg class="chevron" viewBox="0 0 16 16" aria-hidden="true">
        <path
          d="M4 6l4 4 4-4"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </button>
  </h2>
  <div id={`${id}-content`} class="content" hidden={!expanded}>
    {@render children()}
  </div>
</section>

<style>
  .section {
    min-width: 0;
    overflow: hidden;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .heading {
    margin: 0;
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    line-height: var(--line-height-tight);
  }

  .toggle {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    width: 100%;
    min-height: var(--touch-target);
    padding: var(--space-3) var(--density-row-inline);
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }

  .toggle.open {
    border-bottom: var(--border-divider) solid var(--line-divider);
  }

  .toggle:hover {
    background: var(--faint);
  }

  .toggle:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: -2px;
  }

  .chevron {
    flex: none;
    width: 1rem;
    height: 1rem;
    color: var(--ink-muted);
    transform: rotate(-90deg);
  }

  .toggle.open .chevron {
    transform: none;
  }

  .content[hidden] {
    display: none;
  }
</style>
