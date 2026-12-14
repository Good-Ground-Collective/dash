<script lang="ts">
  import PageTitle from '#lib/shell/PageTitle.svelte';
  import ArtifactFrame from '#lib/artifacts-ui/ArtifactFrame.svelte';
  import type { PageProps } from './$types';

  let { params }: PageProps = $props();

  let proposals = $state<string[]>([]);

  function propose(line: string): void {
    proposals = [...proposals, line];
  }
</script>

<PageTitle title="Artifact" />

<section class="preview" aria-labelledby="artifact-title">
  <h1 id="artifact-title">Artifact</h1>

  <div class="stage">
    <ArtifactFrame
      versionId={params.versionId}
      variantKey={params.variantKey}
      title={`Artifact ${params.variantKey}`}
      width={420}
      onselect={(optionLabel) => propose(`Choose ${optionLabel}`)}
      oncomment={(text) => propose(`Note: ${text}`)}
    />
  </div>

  <h2 id="proposals-title">Proposed by the artifact</h2>
  <ol aria-labelledby="proposals-title">
    {#each proposals as proposal, index (index)}
      <li>{proposal}</li>
    {:else}
      <li class="muted">Nothing yet. Nothing is sent until you send it.</li>
    {/each}
  </ol>
</section>

<style>
  .preview {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    min-width: 0;
  }

  .stage {
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    background: var(--surface);
    overflow: hidden;
  }
</style>
