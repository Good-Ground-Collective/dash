<script lang="ts">
  import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
  import type { NeedsYouFeed } from '#lib/needs-you/live-needs-you.ts';
  import { setNeedsYouFeed } from '#lib/needs-you/needs-you-feed-context.ts';
  import { setSummaryPreference } from '#lib/summaries/summary-preference.ts';
  import NeedsYouItemRow from '#lib/needs-you-ui/NeedsYouItemRow.svelte';

  let { item, feed }: { item: NeedsYouItem; feed: NeedsYouFeed } = $props();

  // svelte-ignore state_referenced_locally (the harness mounts once, so it keeps the feed it was given)
  setNeedsYouFeed(feed);
  setSummaryPreference({ enabled: false, set: () => {} });
</script>

<ul>
  <NeedsYouItemRow
    {item}
    now={new Date('2026-12-01T12:30:00.000Z')}
    where={null}
  />
</ul>
