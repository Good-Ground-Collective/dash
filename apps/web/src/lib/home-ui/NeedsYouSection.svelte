<script lang="ts">
  import { onMount } from 'svelte';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import { getNeedsYouFeed } from '#lib/needs-you/needs-you-feed-context.ts';
  import { getNeedsYouSelection } from '#lib/needs-you/selection/needs-you-selection-context.ts';
  import NeedsYouItemRow from '#lib/needs-you-ui/NeedsYouItemRow.svelte';
  import HomeSection from '#lib/home-ui/HomeSection.svelte';

  const items = getNeedsYouFeed();
  const selection = getNeedsYouSelection();

  let entries = $derived(selection.current.items);
  let toLookAt = $derived(selection.current.toLookAt);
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
      {#each entries as item (item.id)}
        <NeedsYouItemRow {item} {now} where={items.where(item)} />
      {/each}
    </ul>
  {:else}
    <p class="empty">Nothing needs you</p>
  {/if}
</HomeSection>

{#if toLookAt.length > 0}
  <HomeSection id="to-look-at-title" title="To look at">
    {#snippet aside()}Nothing is waiting on you here, so these aren’t counted{/snippet}
    <ul class="rows">
      {#each toLookAt as item (item.id)}
        <NeedsYouItemRow {item} {now} where={null} />
      {/each}
    </ul>
  </HomeSection>
{/if}

<style>
  .empty {
    padding: var(--density-row-block) var(--density-row-inline);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .rows {
    --needs-you-row-inline: var(--density-row-inline);

    margin: 0;
    padding: 0;
    list-style: none;
  }
</style>
