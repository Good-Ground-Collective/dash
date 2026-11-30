<script lang="ts">
  import { page } from '$app/state';
  import type { OrphanedObjective } from '#lib/api/objectives-contracts.ts';
  import { HomeDisclosure } from '#lib/home/home-disclosure.ts';
  import { ObjectiveFilter } from '#lib/objectives/objective-filter.ts';
  import {
    type ObjectivesState,
    ObjectivesView,
  } from '#lib/objectives/objectives-view.ts';
  import { OrphanActions } from '#lib/objectives/orphan-actions.ts';
  import { OrphanTargets } from '#lib/objectives/orphan-targets.ts';
  import { OrphanWording } from '#lib/objectives/orphan-wording.ts';
  import ObjectivesFilter from '#lib/objectives-ui/ObjectivesFilter.svelte';
  import ObjectivesNotice from '#lib/objectives-ui/ObjectivesNotice.svelte';
  import OrphanedObjectiveRow from '#lib/objectives-ui/OrphanedObjectiveRow.svelte';
  import FocusInitiative from '#lib/home-ui/FocusInitiative.svelte';
  import HomeSection from '#lib/home-ui/HomeSection.svelte';

  let {
    objectives,
    orphans,
    targets,
  }: {
    objectives: ObjectivesState;
    orphans: OrphanedObjective[];
    targets: ObjectivesState | null;
  } = $props();

  let moveTargets = $derived(OrphanTargets.from(targets));

  let dropped = $derived(OrphanActions.dropped(page.form));

  let view = $derived(new ObjectivesView({ state: objectives }));
  let filter = $derived(new ObjectiveFilter({ url: page.url }));
  let status = $derived(view.status);
  let filterable = $derived(status === 'ready' || status === 'filtered-out');
  let disclosure = $state(new HomeDisclosure());
</script>

<HomeSection id="focus-title" title="Today’s focus">
  {#snippet aside()}
    {#if filterable}
      <ObjectivesFilter options={filter.options} />
    {/if}
  {/snippet}
  {#each view.notices as notice (notice.id)}
    <p class="connection-notice" role="status">
      <span class="login">{notice.login}</span>
      {notice.message}
    </p>
  {/each}
  {#if dropped !== null}
    <p class="connection-notice" role="status">
      {OrphanWording.moved(dropped)}
    </p>
  {/if}
  {#if orphans.length > 0}
    <div class="orphans">
      <h3 class="orphans-title" id="orphans-title">
        No longer in your trackers
      </h3>
      <ul aria-labelledby="orphans-title">
        {#each orphans as orphan (orphan.id)}
          <OrphanedObjectiveRow {orphan} targets={moveTargets} />
        {/each}
      </ul>
    </div>
  {/if}
  {#if status === 'ready'}
    <ol class="initiatives">
      {#each view.initiatives as initiative (initiative.row.id)}
        <FocusInitiative
          {initiative}
          {disclosure}
          ontoggle={(id) => (disclosure = disclosure.toggled(id))}
        />
      {/each}
    </ol>
  {:else}
    <div class="notice"><ObjectivesNotice kind={status} /></div>
  {/if}
</HomeSection>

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
    border-bottom: var(--border-hairline) solid var(--line);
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
