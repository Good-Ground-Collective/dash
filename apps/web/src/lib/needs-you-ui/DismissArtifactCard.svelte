<script lang="ts">
  import type { ArtifactToLookAtNeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
  import { getNeedsYouFeed } from '#lib/needs-you/needs-you-feed-context.ts';
  import DismissButton from '#lib/needs-you-ui/DismissButton.svelte';

  let { item }: { item: ArtifactToLookAtNeedsYouItem } = $props();

  const feed = getNeedsYouFeed();
</script>

<DismissButton onDismiss={() => feed.dismissArtifactCard(item)} />
