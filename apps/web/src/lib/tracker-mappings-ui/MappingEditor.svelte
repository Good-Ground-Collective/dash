<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { onMount, untrack } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import { page } from '$app/state';
  import type { TrackerMapping } from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';
  import { HttpTrackerMappings } from '#lib/api/tracker-mappings/tracker-mappings.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { LiveFeedRefresh } from '#lib/live/live-feed-refresh.ts';
  import { ObjectivesLiveEvents } from '#lib/objectives/objectives-live-events.ts';
  import DueDateTab from '#lib/tracker-mappings-ui/DueDateTab.svelte';
  import MappingStatuses from '#lib/tracker-mappings-ui/MappingStatuses.svelte';
  import MappingTabs from '#lib/tracker-mappings-ui/MappingTabs.svelte';
  import PriorityTab from '#lib/tracker-mappings-ui/PriorityTab.svelte';
  import { MappingFlowSvelte } from '#lib/tracker-mappings/mapping-flow.svelte.ts';
  import { MappingViews } from '#lib/tracker-mappings/mapping-views.ts';

  /** The mapping as the page was served. Later reads and changes are the flow’s. */
  let { initial }: { initial: TrackerMapping } = $props();

  const flow = new MappingFlowSvelte({
    client: HttpTrackerMappings.inBrowser({ baseUrl: API_BASE_URL }),
    mapping: untrack(() => initial),
  });
  const liveEvents = getLiveEventStream();
  const view = $derived(MappingViews.of(page.url.searchParams.get('tab')));

  let mounted = $state(false);
  const disabled = $derived(!mounted || flow.saving);

  onMount(() => {
    mounted = true;
  });

  $effect(() =>
    new LiveFeedRefresh({
      stream: liveEvents,
      definitions: [ObjectivesLiveEvents.SYNCED],
      refresh: async () => flow.refresh(),
    }).start(),
  );
</script>

<MappingTabs current={view} unmappedCount={flow.unmapped.length} />

{#if view === 'priority'}
  <PriorityTab {flow} {disabled} />
{:else if view === 'due-date'}
  <DueDateTab {flow} {disabled} />
{:else}
  <MappingStatuses {flow} {disabled} />
{/if}

<div role="alert" data-part="mapping-problem">
  {#if flow.problem !== null}
    <p class="auth-error">{flow.problem}</p>
  {/if}
</div>

<style>
  [data-part='mapping-problem']:empty {
    display: none;
  }
</style>
