<script lang="ts">
  import type { MissionEpicRow } from '#lib/objectives/mission/mission-rows.ts';
  import Chip from '#lib/objectives-ui/Chip.svelte';

  let { epics }: { epics: MissionEpicRow[] } = $props();
</script>

<ol class="epics" aria-label="Epic order">
  {#each epics as epic, index (epic.id)}
    <li
      class="epic"
      data-state={epic.state}
      aria-current={epic.state === 'now' ? 'step' : undefined}
    >
      <span class="number" aria-hidden="true">{index + 1}</span>
      <div class="body">
        <span class="name">
          <span class="reference">{epic.reference}</span>
          {#if epic.href !== null}
            <a href={epic.href}>{epic.title}</a>
          {:else if epic.title !== null}
            <span>{epic.title}</span>
          {/if}
        </span>
        <span class="facts">
          <Chip tone={epic.tone}>{epic.label}</Chip>
          <span class="detail">{epic.detail}</span>
        </span>
      </div>
    </li>
  {/each}
</ol>

<style>
  .epics {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .epic {
    display: flex;
    gap: var(--space-3);
    min-width: 0;
    padding: var(--space-2) var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
  }

  .epic[data-state='now'] {
    border-color: var(--ink);
    box-shadow: var(--shadow-bubble);
  }

  .epic[data-state='done'] {
    background: transparent;
    color: var(--ink-muted);
  }

  .number {
    display: flex;
    flex: none;
    align-items: center;
    height: var(--touch-target);
    min-width: 2ch;
    font-family: var(--font-mono);
    color: var(--ink-muted);
  }

  .body {
    display: grid;
    flex: 1;
    gap: var(--space-1);
    min-width: 0;
  }

  .name {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 var(--space-2);
    min-width: 0;
    min-height: var(--touch-target);
    overflow-wrap: anywhere;
  }

  .name a {
    display: inline-flex;
    align-items: center;
    min-width: 0;
    min-height: var(--touch-target);
    font-weight: var(--font-weight-medium);
  }

  .epic[data-state='done'] a {
    color: inherit;
  }

  .reference {
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .facts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
  }

  .detail {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }
</style>
