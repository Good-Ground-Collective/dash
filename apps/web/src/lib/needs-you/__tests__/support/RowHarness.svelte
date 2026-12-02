<script lang="ts">
  import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
  import type { NeedsYouFeed } from '#lib/needs-you/live-needs-you.ts';
  import { setNeedsYouFeed } from '#lib/needs-you/needs-you-feed-context.ts';
  import { setSummaryPreference } from '#lib/summaries/summary-preference.ts';
  import NeedsYouItemRow from '#lib/needs-you-ui/NeedsYouItemRow.svelte';

  let { item, feed }: { item: NeedsYouItem; feed: NeedsYouFeed } = $props();

  // The harness only mounts once, so the feed it was given at first is the one it keeps.
  // svelte-ignore state_referenced_locally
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
