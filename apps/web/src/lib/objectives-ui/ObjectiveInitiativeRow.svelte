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
    lead = false,
  }: {
    initiative: InitiativeEntry;
    disclosure: ObjectiveDisclosure;
    ontoggle: (id: string) => void;
    lead?: boolean;
  } = $props();

  let row = $derived(initiative.row);
</script>

<li class="initiative" data-objective={row.id} data-lead={lead || undefined}>
  <div class="head">
    <div class="text">
      <h3>
        <a href={row.href} target="_blank" rel="noreferrer">
          {row.title}<span class="visually-hidden">
            (opens {row.sourceLabel})
          </span>
        </a>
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
  {#if initiative.epics.length > 0}
    <ul class="epics" aria-label={`Epics in ${row.title}`}>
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

  .head {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 44px 32px;
    align-items: center;
    column-gap: 20px;
    padding: var(--space-4) var(--space-4) var(--space-4)
      var(--density-row-inline);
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
    .head {
      grid-template-columns: minmax(0, 1fr) 30px 20px;
      column-gap: 12px;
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
