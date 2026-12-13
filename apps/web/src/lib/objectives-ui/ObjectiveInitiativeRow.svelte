<script lang="ts">
  import type { ObjectiveDisclosure } from '#lib/objectives/objective-disclosure.ts';
  import type { InitiativeEntry } from '#lib/objectives/objectives-view.ts';
  import ObjectiveBadges from '#lib/objectives-ui/ObjectiveBadges.svelte';
  import OverlayMenu from '#lib/objectives-ui/OverlayMenu.svelte';
  import ProgressRing from '#lib/objectives-ui/ProgressRing.svelte';
  import ObjectiveEpicRow from '#lib/objectives-ui/ObjectiveEpicRow.svelte';
  import EpicTasks from '#lib/objectives-ui/EpicTasks.svelte';

  let {
    initiative,
    disclosure,
    ontoggle,
    collapsed,
    oncollapse,
    lead = false,
  }: {
    initiative: InitiativeEntry;
    disclosure: ObjectiveDisclosure;
    ontoggle: (id: string) => void;
    /** Whether the person folded this initiative's epics away. */
    collapsed: boolean;
    oncollapse: () => void;
    lead?: boolean;
  } = $props();

  let row = $derived(initiative.row);
  let hasEpics = $derived(initiative.epics.length > 0);
  let epicsId = $derived(`epics-${row.id}`);
</script>

<li class="initiative" data-objective={row.id} data-lead={lead || undefined}>
  <div class="head" class:foldable={hasEpics}>
    {#if hasEpics}
      <button
        type="button"
        class="toggle"
        aria-expanded={!collapsed}
        aria-controls={collapsed ? undefined : epicsId}
        onclick={oncollapse}
      >
        <span class="chevron" aria-hidden="true">{collapsed ? '▸' : '▾'}</span>
        <span class="visually-hidden">
          {collapsed ? 'Show' : 'Hide'} epics in {row.title}
        </span>
      </button>
    {/if}
    <div class="text">
      <h3>
        <a href={`/objectives/${encodeURIComponent(row.id)}`}>{row.title}</a>
      </h3>
      <ObjectiveBadges {row} />
    </div>
    <ProgressRing ring={row.ring} size="objective" />
    <OverlayMenu
      id={row.id}
      title={row.title}
      actions={initiative.actions}
      source={row.sourceLabel}
    />
  </div>
  {#if hasEpics}
    <ul
      class="epics"
      id={epicsId}
      hidden={collapsed}
      aria-label={`Epics in ${row.title}`}
    >
      {#each initiative.epics as epic (epic.row.id)}
        <ObjectiveEpicRow
          {epic}
          open={disclosure.isOpen(epic.row.id)}
          ontoggle={() => ontoggle(epic.row.id)}
        />
      {/each}
    </ul>
  {:else if row.tasks.items.length > 0}
    <div class="standalone">
      <EpicTasks {row} />
    </div>
  {:else if initiative.standalone}
    <p class="no-epics">No tasks yet.</p>
  {:else if !row.hasTrackedWork}
    <p class="no-epics">
      No epics yet.
      {#if row.labelsEpics}
        Label an issue in this Project <code>epic</code> to add one.
      {/if}
    </p>
  {/if}
</li>

<style>
  .initiative:not(:first-child) {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .initiative {
    --caret-column: 14px;
    --column-gap: 20px;
  }

  .head {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 44px 32px;
    align-items: center;
    column-gap: var(--column-gap);
    padding: var(--space-4) var(--space-4) var(--space-4)
      var(--density-row-inline);
  }

  .head.foldable {
    grid-template-columns: var(--caret-column) minmax(0, 1fr) 44px 32px;
  }

  .head.foldable .toggle {
    grid-column: 1;
  }

  .toggle {
    position: relative;
    display: grid;
    align-self: stretch;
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
    font-family: var(--font-mono);
    font-size: var(--font-size-2xs);
    color: var(--ink-muted);
  }

  .text {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
  }

  h3 {
    overflow-wrap: anywhere;
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
  }

  h3 a {
    color: var(--ink);
    text-decoration: none;
  }

  h3 a:hover {
    text-decoration: underline;
  }

  .epics[hidden] {
    display: none;
  }

  .epics {
    margin: 0 0 var(--space-2);
    padding: 0;
    list-style: none;
  }

  .standalone {
    padding: 0 var(--density-row-inline) var(--space-4);
  }

  .no-epics {
    padding: 0 var(--density-row-inline) var(--space-4);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  code {
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
  }

  @media (width <= 30rem) {
    .initiative {
      --caret-column: 16px;
      --column-gap: 12px;
    }

    .head {
      grid-template-columns: minmax(0, 1fr) 30px 20px;
      column-gap: var(--column-gap);
    }

    .head.foldable {
      grid-template-columns: var(--caret-column) minmax(0, 1fr) 30px 20px;
    }
  }

  @media (width < 40rem) {
    h3 a {
      display: flex;
      align-items: center;
      min-height: var(--touch-target);
    }
  }
</style>
