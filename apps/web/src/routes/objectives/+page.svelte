<script lang="ts">
  import PageTitle from '#lib/shell/PageTitle.svelte';
  import { onMount } from 'svelte';
  import { afterNavigate, invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { ObjectiveFacets } from '#lib/objectives/facets/objective-facets.ts';
  import { FetchObjectivesFilterMemory } from '#lib/objectives/remembered-filter/objectives-filter-memory.ts';
  import { ObjectiveFilter } from '#lib/objectives/objective-filter.ts';
  import { ObjectiveFilterTokens } from '#lib/objectives/facets/objective-filter-tokens.ts';
  import { ObjectiveSyncStatus } from '#lib/objectives/sync/objective-sync-status.ts';
  import { ObjectivesView } from '#lib/objectives/objectives-view.ts';
  import { LiveFeedRefresh } from '#lib/live/live-feed-refresh.ts';
  import { ObjectivesLiveEvents } from '#lib/objectives/objectives-live-events.ts';
  import ObjectiveSyncList from '#lib/objectives-ui/ObjectiveSyncList.svelte';
  import ObjectivesFilterButton from '#lib/objectives-ui/ObjectivesFilterButton.svelte';
  import ObjectivesList from '#lib/objectives-ui/ObjectivesList.svelte';
  import TrackNew from '#lib/objectives-ui/what-to-follow/TrackNew.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const liveEvents = getLiveEventStream();

  let now = $state(new Date());

  $effect(() => {
    void data;
    now = new Date();
  });

  onMount(() =>
    new ClockRefresh({
      refresh: () => {
        now = new Date();
      },
    }).start(),
  );

  $effect(() =>
    new LiveFeedRefresh({
      stream: liveEvents,
      definitions: [
        ObjectivesLiveEvents.SYNCED,
        ObjectivesLiveEvents.OVERLAY_CHANGED,
      ],
      refresh: () => invalidateAll(),
    }).start(),
  );

  afterNavigate(({ type }) => {
    if (type === 'enter') return;
    void new FetchObjectivesFilterMemory({ fetch }).remember({
      search: page.url.search,
    });
  });

  let filter = $derived(
    new ObjectiveFilter({ url: page.url, remembers: true }),
  );
  let providers = $derived(
    new ObjectivesView({ state: data.objectives }).providers,
  );
  let facets = $derived(
    new ObjectiveFacets({
      url: page.url,
      remembers: true,
      providers,
      timeZone: data.viewer?.timeZone ?? 'UTC',
      now,
    }),
  );
  let view = $derived(new ObjectivesView({ state: data.objectives, facets }));
  let status = $derived(view.status);
  let tokens = $derived(
    new ObjectiveFilterTokens({
      url: page.url,
      filter,
      facets,
      remembers: true,
    }),
  );
  let visible = $derived(view.initiatives.length);
  let filterable = $derived(status === 'ready' || status === 'filtered-out');
  let sources = $derived(
    data.objectives.status === 'loaded'
      ? new ObjectiveSyncStatus({
          connections: data.objectives.objectives.connections,
          now,
        }).sources
      : [],
  );
</script>

<PageTitle title="Objectives" />

<section class="objectives" aria-labelledby="objectives-title">
  <header class="intro">
    <div>
      <h1 id="objectives-title">Objectives</h1>
      <p class="muted">
        Every initiative you follow, with its progress and target date. Open one
        for its work and artifacts.
      </p>
    </div>
    <TrackNew githubConnections={data.githubConnections} />
  </header>

  {#if sources.length > 0}
    <ObjectiveSyncList {sources} />
  {/if}

  <div class="panel" role="region" aria-label="Initiatives">
    {#if filterable}
      <div class="controls">
        <ObjectivesFilterButton {tokens} {visible} />
      </div>
    {/if}
    <ObjectivesList
      objectives={data.objectives}
      orphans={data.orphans}
      targets={data.everyObjective}
      connectionNotices={false}
      initialCollapsed={data.collapsedInitiatives}
      {facets}
    />
  </div>
</section>

<style>
  .objectives {
    display: grid;
    gap: var(--space-4);
    min-width: 0;
  }

  .intro {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-3);
  }

  h1 {
    font-family: var(--font-display);
    font-size: var(--font-size-xl);
    font-weight: var(--font-weight-semibold);
    letter-spacing: -0.015em;
    line-height: var(--line-height-tight);
  }

  .muted {
    margin-top: var(--space-1);
    color: var(--ink-muted);
  }

  .panel {
    min-width: 0;
    overflow: hidden;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .controls {
    padding: var(--space-3) var(--density-row-inline);
    border-bottom: var(--border-divider) solid var(--line-divider);
  }
</style>
