<script lang="ts">
  import PageTitle from '#lib/shell/PageTitle.svelte';
  import { onMount } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import { SvelteMap } from 'svelte/reactivity';
  import {
    accountParam,
    GithubFeedView,
    tabParam,
  } from '#lib/github-feed/feed-view.ts';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import { GithubFeedLiveEvents } from '#lib/github-feed/github-feed-live-events.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { LiveFeedRefresh } from '#lib/live/live-feed-refresh.ts';
  import AccountFilter from '#lib/github-feed-ui/AccountFilter.svelte';
  import CiDashboard from '#lib/github-feed-ui/CiDashboard.svelte';
  import ConnectionStatusList from '#lib/github-feed-ui/ConnectionStatusList.svelte';
  import FeedGroupCard from '#lib/github-feed-ui/FeedGroupCard.svelte';
  import FeedNotice from '#lib/github-feed-ui/FeedNotice.svelte';
  import GithubTabs from '#lib/github-feed-ui/GithubTabs.svelte';
  import {
    ReviewQueueLayout,
    type SnoozeOverride,
  } from '#lib/review-queue/review-queue-layout.ts';
  import ReviewQueueList from '#lib/review-queue-ui/ReviewQueueList.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const liveEvents = getLiveEventStream();

  let now = $state(new Date());
  const overrides = new SvelteMap<string, SnoozeOverride>();

  let view = $derived.by(() => {
    // Reading `now` re-derives the view on each clock tick so relative times stay current.
    void now;
    return data.github.status === 'loaded'
      ? new GithubFeedView({
          feed: data.github.feed,
          account: page.url.searchParams.get(accountParam),
          tab: page.url.searchParams.get(tabParam),
          now,
        })
      : null;
  });

  /** The tab links, with the Review requests count following the person's own snoozes before the feed catches up. */
  let tabs = $derived(
    view === null
      ? []
      : view.tabs.map((tab) =>
          tab.key === 'review'
            ? {
                ...tab,
                count: ReviewQueueLayout.groupedCount({
                  queue: view.reviewQueue(),
                  overrides,
                  now,
                }),
              }
            : tab,
        ),
  );

  $effect(() => {
    if (view === null) return;
    const settled = ReviewQueueLayout.settledIds({
      queue: view.unfilteredReviewQueue(),
      overrides,
    });
    for (const id of settled) overrides.delete(id);
  });

  let onReviewTab = $derived(
    (view?.tab ?? GithubFeedView.tabOf(page.url.searchParams.get(tabParam))) ===
      'review',
  );

  let ci = $derived(
    view !== null && view.tab === 'ci'
      ? view.ci({ timeZone: data.viewer?.timeZone ?? 'UTC', now })
      : null,
  );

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
        GithubFeedLiveEvents.SYNCED,
        GithubFeedLiveEvents.SNOOZED,
        GithubFeedLiveEvents.REVIEWED,
      ],
      refresh: () => invalidateAll(),
    }).start(),
  );
</script>

<PageTitle title="GitHub" />

<section class="github" aria-labelledby="github-title">
  <header class="intro">
    <h1 id="github-title">GitHub</h1>
    <p class="muted">
      {#if view !== null && view.status !== 'not-connected'}
        {view.freshness}
      {:else}
        Your GitHub work across every connected account.
        {onReviewTab ? 'Rows open in Dash.' : 'Rows open on GitHub.'}
      {/if}
    </p>
  </header>

  {#if view === null}
    <FeedNotice kind="failed" />
  {:else if view.status === 'not-connected'}
    <FeedNotice kind="not-connected" />
  {:else}
    <div class="controls">
      <AccountFilter options={view.accountOptions} />
      {#if view.unknownAccount !== null}
        <p class="muted" role="status">
          No connection is called “{view.unknownAccount}”, so this shows every
          account. <a href={view.clearAccountHref}>Clear the filter</a>
        </p>
      {/if}
      <ConnectionStatusList statuses={view.connectionStatuses} />
    </div>
    {#if view.status === 'first-sync'}
      <FeedNotice kind="first-sync" />
    {:else}
      <GithubTabs {tabs} />
      {#if ci !== null}
        <CiDashboard {ci} />
      {:else if view.tab === 'review'}
        <ReviewQueueList
          groups={view.groups}
          fromBots={view.botReviewRequests}
          snoozed={view.snoozedReviewRequests}
          {overrides}
          {now}
          timeZone={data.viewer?.timeZone ?? 'UTC'}
        />
      {:else}
        <div class="groups">
          {#each view.groups as group (group.key)}
            <div class="group-panel">
              <FeedGroupCard {group} />
            </div>
          {/each}
        </div>
      {/if}
    {/if}
  {/if}
</section>

<style>
  .github {
    display: grid;
    gap: var(--space-5);
  }

  .intro {
    display: grid;
    gap: var(--space-1);
  }

  h1 {
    font-family: var(--font-display);
    font-size: var(--font-size-xl);
    font-weight: var(--font-weight-semibold);
    letter-spacing: -0.015em;
    line-height: var(--line-height-tight);
  }

  .muted {
    color: var(--ink-muted);
  }

  .controls {
    display: grid;
    gap: var(--space-3);
  }

  .groups {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 26rem), 1fr));
    gap: var(--space-4);
  }

  .group-panel {
    min-width: 0;
    padding: var(--space-4);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }
</style>
