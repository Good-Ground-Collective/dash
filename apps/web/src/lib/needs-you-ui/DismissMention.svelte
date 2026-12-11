<script lang="ts">
  import type { MentionNeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
  import { getNeedsYouFeed } from '#lib/needs-you/needs-you-feed-context.ts';
  import DismissButton from '#lib/needs-you-ui/DismissButton.svelte';

  let { item }: { item: MentionNeedsYouItem } = $props();

  const feed = getNeedsYouFeed();
</script>

<DismissButton onDismiss={() => feed.dismissMention(item)} />
