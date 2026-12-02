<script lang="ts">
  import { page } from '$app/state';
  import type { OrphanedObjective } from '#lib/api/objectives-contracts.ts';
  import { ObjectiveFilter } from '#lib/objectives/objective-filter.ts';
  import {
    type ObjectivesState,
    ObjectivesView,
  } from '#lib/objectives/objectives-view.ts';
  import ObjectivesFilter from '#lib/objectives-ui/ObjectivesFilter.svelte';
  import ObjectivesList from '#lib/objectives-ui/ObjectivesList.svelte';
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

  let filter = $derived(new ObjectiveFilter({ url: page.url }));
  let status = $derived(new ObjectivesView({ state: objectives }).status);
  let filterable = $derived(status === 'ready' || status === 'filtered-out');
</script>

<HomeSection id="focus-title" title="Today’s focus">
  {#snippet aside()}
    {#if filterable}
      <ObjectivesFilter options={filter.options} />
    {/if}
  {/snippet}
  <ObjectivesList {objectives} {orphans} {targets} lead />
</HomeSection>
