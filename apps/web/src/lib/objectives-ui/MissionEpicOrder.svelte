<script lang="ts">
  import type { MissionEpicRow } from '#lib/objectives/mission/mission-rows.ts';
  import Chip from '#lib/objectives-ui/Chip.svelte';
  import MissionWaves from '#lib/objectives-ui/MissionWaves.svelte';

  let { epics }: { epics: MissionEpicRow[] } = $props();
</script>

<ol class="epics" aria-label="Epic order">
  {#each epics as epic (epic.id)}
    <li
      class="epic"
      data-state={epic.state}
      aria-current={epic.state === 'now' ? 'step' : undefined}
    >
      {#if epic.state === 'done'}
        <details>
          <summary class="line">
            <Chip tone={epic.tone}>{epic.label}</Chip>
            <span class="name">
              <span class="reference">{epic.reference}</span>
              {#if epic.title !== null}
                <span>{epic.title}</span>
              {/if}
            </span>
          </summary>
          <p class="opened">
            <span class="detail">{epic.detail}</span>
            {#if epic.href !== null}
              <a href={epic.href}>Open {epic.reference}</a>
            {/if}
          </p>
        </details>
      {:else}
        <div class="line">
          <Chip tone={epic.tone}>{epic.label}</Chip>
          <span class="name">
            <span class="reference">{epic.reference}</span>
            {#if epic.href !== null}
              <a href={epic.href}>{epic.title}</a>
            {:else if epic.title !== null}
              <span>{epic.title}</span>
            {/if}
          </span>
          <span class="detail">{epic.detail}</span>
        </div>
        {#if epic.waves.length > 0}
          <div class="waves">
            <MissionWaves waves={epic.waves} />
          </div>
        {/if}
      {/if}
    </li>
  {/each}
</ol>

<style>
  .epics {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .epic {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
    padding: var(--space-2) var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
  }

  .epic[data-state='now'] {
    border-color: var(--ink);
    box-shadow: inset var(--space-1) 0 0 var(--ink);
  }

  .epic[data-state='later'] {
    color: var(--ink-muted);
  }

  summary.line {
    min-height: var(--touch-target);
    cursor: pointer;
  }

  summary.line::before {
    content: '';
    flex: none;
    width: var(--space-2);
    height: var(--space-2);
    border-right: calc(var(--border-hairline) * 2) solid var(--ink-muted);
    border-bottom: calc(var(--border-hairline) * 2) solid var(--ink-muted);
    transform: rotate(-45deg);
  }

  details[open] > summary.line::before {
    transform: rotate(45deg);
  }

  .opened {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-3);
    margin: 0;
    padding-top: var(--space-2);
  }

  .opened a {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    font-weight: var(--font-weight-medium);
  }

  .line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
    min-width: 0;
  }

  .name {
    display: flex;
    flex: 1 1 10rem;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .name a {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    font-weight: var(--font-weight-medium);
  }

  .reference {
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .detail {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .waves {
    min-width: 0;
  }
</style>
