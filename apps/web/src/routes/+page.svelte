<script lang="ts">
  import PageTitle from '#lib/shell/PageTitle.svelte';
  import { onMount, untrack } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import { invalidateAll } from '$app/navigation';
  import { HttpAgentSessions } from '#lib/agents/http-agent-sessions.ts';
  import { LiveAgentSessions } from '#lib/agents/live-agent-sessions.ts';
  import { HttpBenchSettings } from '#lib/api/benches/bench-settings.ts';
  import { HttpBenches } from '#lib/api/benches/http-benches.ts';
  import { LiveBenches } from '#lib/benches/live-benches.ts';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import { HomeFeed } from '#lib/home/home-feed.ts';
  import { HomeGreeting } from '#lib/home/home-greeting.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { LiveFeedRefresh } from '#lib/live/live-feed-refresh.ts';
  import { ObjectivesLiveEvents } from '#lib/objectives/objectives-live-events.ts';
  import { GithubFeedLiveEvents } from '#lib/github-feed/github-feed-live-events.ts';
  import { SetupChecklist } from '#lib/onboarding/setup-checklist.ts';
  import SetupChecklistCard from '#lib/onboarding-ui/SetupChecklistCard.svelte';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';
  import BriefingCard from '#lib/briefing-ui/BriefingCard.svelte';
  import AgentsNowSection from '#lib/home-ui/AgentsNowSection.svelte';
  import BenchesNowSection from '#lib/home-ui/BenchesNowSection.svelte';
  import NeedsYouSection from '#lib/home-ui/NeedsYouSection.svelte';
  import SinceYesterdaySection from '#lib/home-ui/SinceYesterdaySection.svelte';
  import TodaysFocus from '#lib/home-ui/TodaysFocus.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const liveEvents = getLiveEventStream();

  const agents = new LiveAgentSessions({
    initial: untrack(() =>
      data.agents?.status === 'loaded' ? data.agents.sessions : [],
    ),
    loaded: untrack(() => data.agents?.status === 'loaded'),
    stream: liveEvents,
    reads: HttpAgentSessions.inBrowser({ baseUrl: API_BASE_URL }),
  });

  $effect(() => {
    agents.reset({
      sessions: data.agents?.status === 'loaded' ? data.agents.sessions : [],
      loaded: data.agents?.status === 'loaded',
    });
  });

  const benches = new LiveBenches({
    initial: untrack(() =>
      data.benches?.status === 'loaded' ? data.benches.benches : [],
    ),
    loaded: untrack(() => data.benches?.status === 'loaded'),
    stream: liveEvents,
    reads: HttpBenches.inBrowser({ baseUrl: API_BASE_URL }),
    settings: HttpBenchSettings.inBrowser({ baseUrl: API_BASE_URL }),
  });

  let noActiveWorkspace = $derived(
    data.agents?.status === 'no-active-workspace' ||
      data.benches?.status === 'no-active-workspace',
  );

  let now = $state(new Date());

  $effect(() => {
    void data;
    now = new Date();
  });

  onMount(() => agents.start());

  onMount(() => benches.start());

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
        GithubFeedLiveEvents.SYNCED,
        GithubFeedLiveEvents.SNOOZED,
      ],
      refresh: () => invalidateAll(),
    }).start(),
  );

  const management = getConnectionManagement();
  let checklist = $derived(
    SetupChecklist.from(data.checklist, {
      manageConnections: management.allowed,
    }),
  );
  let greeting = $derived(
    new HomeGreeting({ now, name: data.viewer?.name ?? null }),
  );
  let feed = $derived(
    data.github === null
      ? null
      : new HomeFeed({
          state: data.github,
          now,
          objectives: data.everyObjective,
          agentSessions: agents.sessions.list,
        }),
  );
</script>

<PageTitle title="Home" />

<section class="home" aria-labelledby="home-title">
  <header class="greeting">
    <h1 id="home-title">{greeting.salutation}</h1>
    <p class="date">{greeting.date}</p>
  </header>
  {#if checklist}
    <SetupChecklistCard {checklist} />
  {/if}
  {#if feed !== null}
    {#if data.briefing !== null}
      <BriefingCard briefing={data.briefing} {now} />
    {/if}
    <div class="columns">
      <div class="column main">
        <NeedsYouSection />
        {#if data.objectives !== null}
          <TodaysFocus
            objectives={data.objectives}
            orphans={data.orphans}
            targets={data.everyObjective}
          />
        {/if}
      </div>
      <div class="column side">
        <AgentsNowSection feed={agents} {noActiveWorkspace} />
        <BenchesNowSection
          feed={benches}
          sessions={agents.sessions.list}
          sessionsLoaded={agents.loaded}
          {noActiveWorkspace}
          benchesWithoutWorkspace={data.benches?.status ===
            'no-active-workspace'}
          {now}
        />
        <SinceYesterdaySection {feed} />
      </div>
    </div>
  {:else if !checklist}
    <div class="panel">
      <p class="empty-title">Nothing here yet</p>
      <p class="empty-body">
        Objectives, agents and benches will gather here as they come online.
      </p>
    </div>
  {/if}
</section>

<style>
  .home {
    display: grid;
    gap: var(--space-5);
  }

  .greeting {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
  }

  h1 {
    font-family: var(--font-display);
    font-size: var(--font-size-xl);
    font-weight: var(--font-weight-semibold);
    letter-spacing: -0.015em;
    line-height: var(--line-height-tight);
  }

  .date {
    color: var(--ink-muted);
  }

  .columns {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: var(--space-5);
  }

  .column {
    display: grid;
    gap: var(--space-5);
    min-width: 0;
  }

  .main {
    flex: 3 1 32rem;
  }

  .side {
    flex: 2 1 21rem;
  }

  .panel {
    padding: var(--space-6) var(--space-5);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .empty-title {
    font-weight: var(--font-weight-medium);
  }

  .empty-body {
    margin-top: var(--space-1);
    color: var(--ink-muted);
  }
</style>
