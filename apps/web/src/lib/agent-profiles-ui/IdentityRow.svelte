<script lang="ts">
  import type { Snippet } from 'svelte';
  import {
    type ShellIconName,
    shellIconPaths,
  } from '#lib/shell/shell-icon-paths.ts';

  /**
   * One identity agents can hold: its name and details, then its status beside what can be done
   * with it.
   */
  let {
    name,
    label = name,
    icon,
    tone = 'neutral',
    status,
    details,
    actions,
    children,
  }: {
    name: string;
    /** What the row is called where several share a name. */
    label?: string;
    icon: ShellIconName;
    tone?: 'ok' | 'warn' | 'bad' | 'neutral';
    /** Absent when where it stands isn't known. */
    status?: string;
    details?: Snippet;
    actions?: Snippet;
    children?: Snippet;
  } = $props();
</script>

<li>
  <div class="row" role="group" aria-label={label}>
    <div class="text">
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path fill-rule="evenodd" d={shellIconPaths[icon]} />
      </svg>
      <div class="lines">
        <span class="name">{name}</span>
        {@render details?.()}
      </div>
    </div>
    <div class="standing">
      {#if status !== undefined}
        <span class="pill" data-tone={tone}>{status}</span>
      {/if}
      <div class="actions">
        {@render actions?.()}
      </div>
    </div>
    {@render children?.()}
  </div>
</li>

<style>
  .row {
    display: grid;
    gap: var(--space-3);
    min-width: 0;
    padding: var(--space-3) 0;
  }

  .text {
    display: flex;
    gap: var(--space-3);
  }

  svg {
    flex: none;
    width: 1.25rem;
    height: 1.25rem;
  }

  .lines {
    display: grid;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .name {
    font-weight: var(--font-weight-medium);
  }

  .standing {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
    margin-left: auto;
  }

  .pill {
    padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-pill);
    background: var(--faint);
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    white-space: nowrap;
  }

  .pill[data-tone='ok'] {
    background: var(--ok-surface);
    color: var(--ok);
  }

  .pill[data-tone='warn'] {
    background: var(--warn-surface);
    color: var(--warn);
  }

  .pill[data-tone='bad'] {
    background: var(--bad-surface);
    color: var(--bad);
  }
</style>
