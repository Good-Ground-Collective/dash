<script lang="ts">
  import { ArtifactSheetWording } from '#lib/artifacts/artifact-sheet-wording.ts';
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
  import ArtifactFrame from '#lib/artifacts-ui/ArtifactFrame.svelte';
  import ArtifactSheetTabs from '#lib/artifacts-ui/ArtifactSheetTabs.svelte';
  import type { NeedsYouAskArtifact } from '#lib/needs-you/needs-you-ask-contracts.ts';

  /** The artifact itself: a tab for each variant, what the frame is (file, version, sandboxed, width), the live frame filling the space it is given, and the lines that say what changed in it. The frame is reloaded in place when the version or the variant changes. Without a version id to load, it says the preview isn't ready instead of drawing a frame. */
  let {
    artifact,
    variant,
    agent,
    updatedTo,
    proposal,
    onselectvariant,
    onselect,
    oncomment,
    onescape,
  }: {
    artifact: NeedsYouAskArtifact;
    /** The variant showing, `undefined` when the artifact has none. */
    variant: NeedsYouAskArtifact['variants'][number] | undefined;
    agent: string;
    /** The version the frame was just updated to, `null` while it hasn't been. */
    updatedTo: number | null;
    /** What the artifact last proposed that the person hasn't touched since. */
    proposal: 'pick' | 'note' | null;
    onselectvariant: (variantKey: string) => void;
    onselect: (optionLabel: string) => void;
    oncomment: (text: string) => void;
    onescape: () => void;
  } = $props();

  const panelId = $props.id();
</script>

<div class="stage">
  {#if artifact.variants.length > 1}
    <ArtifactSheetTabs
      variants={artifact.variants}
      selected={variant?.key ?? ''}
      {panelId}
      onselect={onselectvariant}
    />
  {/if}
  <p class="label" data-part="sheet-frame-label">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="10" width="16" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </svg>
    <span>{ArtifactSheetWording.frameLabel(artifact)}</span>
    <span class="width">{ArtifactSheetWording.WIDTH}</span>
  </p>
  <div class="frame" id={panelId} role="tabpanel" aria-label={variant?.label}>
    {#if variant !== undefined && artifact.versionId === undefined}
      <p class="missing" data-part="sheet-frame-missing">
        {ArtifactsWording.THUMBNAIL_MISSING}
      </p>
    {:else if variant !== undefined && artifact.versionId !== undefined}
      {@const versionId = artifact.versionId}
      {#key `${versionId}:${variant.key}`}
        <ArtifactFrame
          {versionId}
          variantKey={variant.key}
          title={`${artifact.title}, ${variant.label}`}
          width={420}
          fill
          {onselect}
          {oncomment}
          {onescape}
        />
      {/key}
    {/if}
  </div>
  <div class="notices" role="status">
    {#if updatedTo !== null}
      <p class="notice" data-part="sheet-updated">
        {ArtifactSheetWording.updated(updatedTo)}
      </p>
    {/if}
    {#if proposal === 'pick'}
      <p class="notice" data-part="sheet-proposal">
        {ArtifactSheetWording.proposedPick(agent)}
      </p>
    {:else if proposal === 'note'}
      <p class="notice" data-part="sheet-proposal">
        {ArtifactSheetWording.proposedNote(agent)}
      </p>
    {/if}
  </div>
</div>

<style>
  .stage {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-height: 0;
    padding: var(--space-1) 0 0;
  }

  .label {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-4);
    font-family: var(--font-mono);
    font-size: var(--font-size-2xs);
    color: var(--ink-muted);
  }

  .label svg {
    flex: none;
    width: 0.75rem;
    height: 0.75rem;
    fill: none;
    stroke: currentcolor;
    stroke-width: 2;
  }

  .width {
    margin-left: auto;
  }

  .frame {
    flex: 1 1 auto;
    min-height: 8rem;
    border-block: var(--border-hairline) dashed var(--line);
    background: var(--bg);
  }

  .missing {
    padding: var(--space-4);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .notices {
    display: flex;
    flex-direction: column;
    padding: 0 var(--space-4);
  }

  .notice {
    padding: var(--space-1) 0;
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }
</style>
