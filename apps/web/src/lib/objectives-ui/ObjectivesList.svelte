<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import type { OrphanedObjective } from '#lib/api/objectives-contracts.ts';
  import type { ObjectiveFacets } from '#lib/objectives/facets/objective-facets.ts';
  import { CollapsedInitiatives } from '#lib/objectives/collapse/collapsed-initiatives.ts';
  import { CollapsedInitiativesStore } from '#lib/objectives/collapse/collapsed-initiatives-store.ts';
  import { ObjectiveDisclosure } from '#lib/objectives/objective-disclosure.ts';
  import {
    type ObjectivesState,
    ObjectivesView,
  } from '#lib/objectives/objectives-view.ts';
  import { OrphanActions } from '#lib/objectives/orphans/orphan-actions.ts';
  import { OrphanTargets } from '#lib/objectives/orphans/orphan-targets.ts';
  import { OrphanWording } from '#lib/objectives/orphans/orphan-wording.ts';
  import ObjectiveInitiativeRow from '#lib/objectives-ui/ObjectiveInitiativeRow.svelte';
  import ObjectivesNotice from '#lib/objectives-ui/ObjectivesNotice.svelte';
  import OrphanedObjectiveRow from '#lib/objectives-ui/OrphanedObjectiveRow.svelte';

  let {
    objectives,
    orphans,
    targets,
    connectionNotices = true,
    facets,
    lead = false,
    initialCollapsed = [],
  }: {
    objectives: ObjectivesState;
    orphans: OrphanedObjective[];
    targets: ObjectivesState | null;
    /** Off where the page already shows each connection's error beside its sync time. */
    connectionNotices?: boolean;
    /** Narrows the list by source, priority and due date. Home passes none. */
    facets?: ObjectiveFacets;
    /** Marks the first objective as the one to start with; Home's Today's focus sets it. */
    lead?: boolean;
    /** The initiatives the server read as folded, so the first render matches the browser's memory. */
    initialCollapsed?: string[];
  } = $props();

  let moveTargets = $derived(OrphanTargets.from(targets));

  let dropped = $derived(OrphanActions.dropped(page.form));

  let view = $derived(new ObjectivesView({ state: objectives, facets }));
  let disclosure = $state(new ObjectiveDisclosure());

  let store = $derived(
    new CollapsedInitiativesStore({ viewerId: page.data.viewer?.id }),
  );
  let remembered = $state<CollapsedInitiatives | null>(null);
  let collapsed = $derived(
    remembered ?? new CollapsedInitiatives({ collapsed: initialCollapsed }),
  );

  onMount(() => {
    const stored = store.read();
    if (stored.ids.length === 0) return;
    remembered = stored;
    store.write(stored);
  });

  function toggleInitiative(id: string): void {
    remembered = collapsed.toggled(id);
    store.write(remembered);
  }
</script>

{#if connectionNotices}
  {#each view.notices as notice (notice.id)}
    <p class="connection-notice" role="status">
      <span class="login">{notice.name}</span>
      {notice.message}
    </p>
  {/each}
{/if}
{#if dropped !== null}
  <p class="connection-notice" role="status">
    {OrphanWording.moved(dropped)}
  </p>
{/if}
{#if orphans.length > 0}
  <div class="orphans">
    <h3 class="orphans-title" id="orphans-title">No longer in your trackers</h3>
    <ul aria-labelledby="orphans-title">
      {#each orphans as orphan (orphan.id)}
        <OrphanedObjectiveRow {orphan} targets={moveTargets} />
      {/each}
    </ul>
  </div>
{/if}
{#if view.status === 'ready'}
  <ol class="initiatives">
    {#each view.initiatives as initiative, index (initiative.row.id)}
      <ObjectiveInitiativeRow
        {initiative}
        lead={lead && index === 0}
        {disclosure}
        collapsed={collapsed.isCollapsed(initiative.row.id)}
        ontogglecollapsed={() => toggleInitiative(initiative.row.id)}
        ontoggle={(id) => (disclosure = disclosure.toggled(id))}
      />
    {/each}
  </ol>
{:else}
  <div class="notice">
    <ObjectivesNotice kind={view.status} filters={view.activeFilters} />
  </div>
{/if}

<style>
  .connection-notice {
    margin: var(--space-3) var(--density-row-inline) 0;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    background: var(--warn-surface);
    color: var(--warn);
    font-size: var(--font-size-sm);
    overflow-wrap: anywhere;
  }

  .login {
    margin-right: var(--space-1);
    font-family: var(--font-mono);
    font-weight: var(--font-weight-medium);
  }

  .orphans {
    border-bottom: var(--border-divider) solid var(--line-divider);
  }

  .orphans-title {
    padding: var(--space-4) var(--density-row-inline) 0;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    color: var(--warn);
  }

  .orphans ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .initiatives {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .notice {
    padding: var(--space-4);
  }
</style>
