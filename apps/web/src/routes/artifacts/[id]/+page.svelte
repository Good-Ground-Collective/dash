<script lang="ts">
  import PageTitle from '#lib/shell/PageTitle.svelte';
  import { ArtifactLibraryWording } from '#lib/artifacts/library/artifact-library-wording.ts';
  import ArtifactPage from '#lib/artifacts-ui/library/ArtifactPage.svelte';
  import type { PageProps } from './$types';

  /** `/artifacts/:artifactId`: the artifact the loader found, or the line that says there is no active workspace or Mission Control could not send it. The artifact is keyed so following a link to another one starts over. */
  let { data }: PageProps = $props();

  let loaded = $derived(data.state.status === 'loaded' ? data.state : null);
</script>

<PageTitle title={loaded?.artifact.title ?? ArtifactLibraryWording.HEADING} />

{#if loaded !== null}
  {#key loaded.artifact.artifactId}
    <ArtifactPage artifact={loaded.artifact} comments={loaded.comments} />
  {/key}
{:else if data.state.status === 'no-active-workspace'}
  <p class="failed" role="status">
    {ArtifactLibraryWording.NO_ACTIVE_WORKSPACE}
  </p>
{:else}
  <p class="failed" role="alert">{ArtifactLibraryWording.PAGE_FAILED}</p>
{/if}

<style>
  .failed {
    padding: var(--space-4);
    color: var(--ink-muted);
  }
</style>
