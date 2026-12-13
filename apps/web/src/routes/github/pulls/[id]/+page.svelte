<script lang="ts">
  import PageTitle from '#lib/shell/PageTitle.svelte';
  import { onMount } from 'svelte';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import { PullView } from '#lib/pull-view/pull-view.ts';
  import PullDescription from '#lib/pull-view-ui/PullDescription.svelte';
  import PullChecksPanel from '#lib/pull-view-ui/PullChecksPanel.svelte';
  import PullHeader from '#lib/pull-view-ui/PullHeader.svelte';
  import PullLinePicks from '#lib/pull-view-ui/PullLinePicks.svelte';
  import PullLinkedTicket from '#lib/pull-view-ui/PullLinkedTicket.svelte';
  import PullConversation from '#lib/pull-view-ui/PullConversation.svelte';
  import PullReviewPanel from '#lib/pull-view-ui/PullReviewPanel.svelte';
  import PullReviewers from '#lib/pull-view-ui/PullReviewers.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  let now = $state(new Date());
  const view = $derived(
    data.pull.status === 'loaded' && data.live !== null
      ? new PullView({
          found: data.pull.found,
          now,
          live: data.live,
          linkedTickets: data.linkedTickets,
        })
      : null,
  );

  onMount(() =>
    new ClockRefresh({
      refresh: () => {
        now = new Date();
      },
      intervalMs: 30_000,
    }).start(),
  );
</script>

<PageTitle title={`${view?.title ?? 'Pull request'} · GitHub`} />

<section class="pull" aria-labelledby="pull-title">
  <a class="back" href="/github?tab=review">← Review requests</a>

  {#if view === null}
    <div class="notice" role="status">
      <h1 id="pull-title" class="title">This pull request didn’t load</h1>
      <p class="body">
        Mission Control didn’t send your GitHub feed. Reload to try again; the
        rest of Dash still works.
      </p>
    </div>
  {:else}
    <PullHeader {view} titleId="pull-title" />
    {#if view.isOpen}
      {#key view.id}
        <PullReviewPanel {view} review={data.review} />
      {/key}
    {/if}
    <PullDescription {view} />
    {#if data.picks !== null}
      {#key view.id}
        <PullLinePicks
          {view}
          picks={data.picks}
          timeZone={data.viewer?.timeZone ?? 'UTC'}
        />
      {/key}
    {/if}
    <PullLinkedTicket {view} />
    <PullChecksPanel {view} />
    {#if view.liveFailure !== null}
      <div class="notice" role="status">
        <h2 class="title">The conversation didn’t load</h2>
        <p class="body">{view.liveFailure}</p>
      </div>
    {:else}
      <PullConversation {view} />
      <PullReviewers {view} />
    {/if}
  {/if}
</section>

<style>
  .pull {
    display: grid;
    gap: var(--space-5);
    min-width: 0;
  }

  .back {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    width: fit-content;
    color: var(--ink-muted);
  }

  .notice {
    display: grid;
    gap: var(--space-1);
    padding: var(--space-4);
    border-radius: var(--radius-control);
    background: var(--warn-surface);
  }

  .title {
    font-size: inherit;
    font-weight: var(--font-weight-medium);
    color: var(--warn);
  }

  .body {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }
</style>
