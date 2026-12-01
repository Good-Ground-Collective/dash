<script lang="ts">
  import { onMount } from 'svelte';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import type { HomeFeed } from '#lib/home/home-feed.ts';
  import { getNeedsYouFeed } from '#lib/needs-you/needs-you-feed-context.ts';
  import { getNeedsYouSelection } from '#lib/needs-you/selection/needs-you-selection-context.ts';
  import NeedsYouItemRow from '#lib/needs-you-ui/NeedsYouItemRow.svelte';
  import FeedNotice from '#lib/github-feed-ui/FeedNotice.svelte';
  import FeedRowLink from '#lib/github-feed-ui/FeedRowLink.svelte';
  import HomeSection from '#lib/home-ui/HomeSection.svelte';

  let { feed }: { feed: HomeFeed } = $props();

  const items = getNeedsYouFeed();
  const selection = getNeedsYouSelection();

  let status = $derived(feed.status);
  let entries = $derived(selection.current.entries);
  let now = $state(new Date());

  onMount(() =>
    new ClockRefresh({
      refresh: () => {
        now = new Date();
      },
    }).start(),
  );
</script>

<HomeSection id="needs-you-title" title="Needs you">
  {#snippet aside()}Only things you’re the blocker on{/snippet}
  {#if entries.length > 0}
    <ul class="rows">
      {#each entries as entry (entry.id)}
        {#if entry.source === 'item'}
          <NeedsYouItemRow
            item={entry.item}
            {now}
            where={items.where(entry.item)}
          />
        {:else}
          <FeedRowLink row={entry.row} />
        {/if}
      {/each}
    </ul>
  {:else if status !== 'ready'}
    <div class="notice"><FeedNotice kind={status} /></div>
  {:else}
    <p class="empty">Nothing needs you</p>
  {/if}
</HomeSection>

<style>
  .notice {
    padding: var(--space-4);
  }

  .empty {
    padding: var(--density-row-block) var(--density-row-inline);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .rows {
    margin: 0;
    padding: 0;
    list-style: none;
  }
</style>
