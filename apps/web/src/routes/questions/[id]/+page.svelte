<script lang="ts">
  import PageTitle from '#lib/shell/PageTitle.svelte';
  import StudioPage from '#lib/artifacts-ui/studio/StudioPage.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<PageTitle title="Studio" />

<StudioPage {data} />
