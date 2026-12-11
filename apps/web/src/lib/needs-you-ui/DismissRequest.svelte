<script lang="ts">
  import type { AgentNeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
  import { getNeedsYouFeed } from '#lib/needs-you/needs-you-feed-context.ts';
  import DismissButton from '#lib/needs-you-ui/DismissButton.svelte';

  let { item }: { item: AgentNeedsYouItem } = $props();

  const feed = getNeedsYouFeed();
</script>

<DismissButton
  onDismiss={() => feed.dismiss(item)}
  note="Clears it from Dash. Your agent isn’t answered."
/>
