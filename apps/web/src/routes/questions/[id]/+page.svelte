<script lang="ts">
  import StudioPage from '#lib/artifacts-ui/StudioPage.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head>
  <title>Studio · Dash</title>
</svelte:head>

<StudioPage {data} />
