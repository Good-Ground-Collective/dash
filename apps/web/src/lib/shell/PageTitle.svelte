<script lang="ts">
  import { getNeedsYouSelection } from '#lib/needs-you/selection/needs-you-selection-context.ts';
  import { PageTitleWording } from '#lib/shell/page-title-wording.ts';

  let { title }: { title: string } = $props();

  const selection = getNeedsYouSelection();
  const wording = $derived(
    PageTitleWording.of({ title, count: selection.current.count }),
  );
</script>

<svelte:head>
  <title>{wording}</title>
</svelte:head>
