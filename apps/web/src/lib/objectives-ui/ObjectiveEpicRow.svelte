<script lang="ts">
  import type { ObjectiveEntry } from '#lib/objectives/objectives-view.ts';
  import ObjectiveBadges from '#lib/objectives-ui/ObjectiveBadges.svelte';
  import EpicTasks from '#lib/objectives-ui/EpicTasks.svelte';
  import OverlayMenu from '#lib/objectives-ui/OverlayMenu.svelte';
  import ProgressRing from '#lib/objectives-ui/ProgressRing.svelte';

  let {
    epic,
    open,
    ontoggle,
  }: { epic: ObjectiveEntry; open: boolean; ontoggle: () => void } = $props();

  let row = $derived(epic.row);
  let panelId = $derived(`epic-${row.id}`);
  let named = $derived(`: ${row.title}`);
</script>

<li class="epic" class:quiet={row.status !== 'active'} data-objective={row.id}>
  <div class="summary">
    <button
      type="button"
      class="toggle"
      aria-expanded={open}
      aria-controls={open ? panelId : undefined}
      onclick={ontoggle}
    >
      <span class="chevron" aria-hidden="true">{open ? '▾' : '▸'}</span>
      <span class="visually-hidden">{open ? 'Hide' : 'Show'} {row.title}</span>
    </button>
    <span class="text">
      <a class="title" href={`/objectives/${encodeURIComponent(row.id)}`}>
        {row.title}
      </a>
      <ObjectiveBadges {row} />
    </span>
    <ProgressRing ring={row.ring} size="epic" quiet={row.status !== 'active'} />
    <OverlayMenu
      id={row.id}
      title={row.title}
      actions={epic.actions}
      source={row.sourceLabel}
    />
  </div>
  {#if open}
    <div class="details" id={panelId}>
      {#if row.next !== null}
        <a class="line" href={row.next.href} target="_blank" rel="noreferrer">
          <span class="label">Next</span>
          {row.next.title}
        </a>
      {/if}
      {#if row.update !== null}
        <a class="line" href={row.update.href} target="_blank" rel="noreferrer">
          {row.update.text}
        </a>
      {/if}
      <EpicTasks {row} />
      <a class="line open" href={row.href} target="_blank" rel="noreferrer">
        Open on {row.sourceLabel}<span class="visually-hidden">{named}</span>
      </a>
    </div>
  {/if}
</li>

<style>
  .epic {
    --caret-column: 10px;
    --column-gap: 12px;

    border-top: var(--border-hairline) solid var(--faint);
  }

  .summary {
    display: grid;
    grid-template-columns: var(--caret-column) minmax(0, 1fr) 30px 20px;
    align-items: center;
    column-gap: var(--column-gap);
    padding: var(--space-2) var(--space-4) var(--space-2)
      var(--density-row-inline);
  }

  .toggle {
    position: relative;
    display: grid;
    align-self: stretch;
    grid-column: 1;
    align-items: center;
    min-width: 0;
    min-height: var(--touch-target);
    padding: 0;
    border: 0;
    background: transparent;
    text-align: left;
    cursor: pointer;
  }

  .toggle::after {
    content: '';
    position: absolute;
    inset: 0 calc(var(--column-gap) * -1) 0 calc(var(--density-row-inline) * -1);
  }

  .chevron {
    align-self: center;
    font-family: var(--font-mono);
    font-size: var(--font-size-2xs);
    color: var(--ink-muted);
  }

  .text {
    display: grid;
    grid-column: 2;
    align-self: center;
    gap: var(--space-1);
    min-width: 0;
  }

  .quiet .title {
    font-weight: var(--font-weight-regular);
    color: var(--ink-muted);
  }

  .title {
    min-width: 0;
    overflow-wrap: anywhere;
    font-weight: var(--font-weight-medium);
    color: var(--ink);
    text-decoration: none;
  }

  .title:hover {
    text-decoration: underline;
  }

  @media (width > 30rem) {
    .epic {
      --caret-column: 14px;
      --column-gap: 20px;
    }

    .summary {
      grid-template-columns: var(--caret-column) minmax(0, 1fr) 44px 32px;
      padding-block: var(--space-3);
    }

    .toggle {
      min-height: 0;
    }
  }

  .details {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
    padding: 0 var(--density-row-inline) var(--space-3)
      calc(var(--density-row-inline) + var(--caret-column) + var(--column-gap));
  }

  .line {
    overflow-wrap: anywhere;
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
    text-decoration: none;
  }

  a.line:hover {
    color: var(--ink);
    text-decoration: underline;
  }

  .line.open {
    display: flex;
    align-items: center;
    justify-self: start;
    min-height: var(--touch-target);
    font-weight: var(--font-weight-medium);
    color: var(--ink);
  }

  .label {
    margin-right: var(--space-1);
    font-size: var(--font-size-2xs);
    font-weight: var(--font-weight-semibold);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  @media (width < 40rem) {
    .title,
    a.line {
      display: flex;
      align-items: center;
      min-height: var(--touch-target);
    }
  }
</style>
