<script lang="ts">
  import { page } from '$app/state';
  import PageTitle from '#lib/shell/PageTitle.svelte';
  import ArtifactList from '#lib/artifacts-ui/library/ArtifactList.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<PageTitle title="Artifacts" />

{#key page.url.search}
  <ArtifactList {data} />
{/key}
