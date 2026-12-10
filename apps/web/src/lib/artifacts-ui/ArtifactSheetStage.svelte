<script lang="ts">
  import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
  import type { CommentPickerSvelte } from '#lib/artifacts/comment-picker.svelte.ts';
  import type { PassageCommentSvelte } from '#lib/artifacts/passages/passage-comment.svelte.ts';
  import { ArtifactPins } from '#lib/artifacts/artifact-pins.ts';
  import { ArtifactTextPins } from '#lib/artifacts/passages/artifact-text-pins.ts';
  import { ArtifactSheetWording } from '#lib/artifacts/artifact-sheet-wording.ts';
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
  import { StudioWidths } from '#lib/artifacts/studio/studio-widths.ts';
  import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';
  import ArtifactCommentBottomSheet from '#lib/artifacts-ui/ArtifactCommentBottomSheet.svelte';
  import ArtifactCommentComposer from '#lib/artifacts-ui/ArtifactCommentComposer.svelte';
  import ArtifactFrame from '#lib/artifacts-ui/ArtifactFrame.svelte';
  import ArtifactPickerBar from '#lib/artifacts-ui/ArtifactPickerBar.svelte';
  import ArtifactSelectionBar from '#lib/artifacts-ui/ArtifactSelectionBar.svelte';
  import ArtifactSheetTabs from '#lib/artifacts-ui/ArtifactSheetTabs.svelte';
  import type { NeedsYouAskArtifact } from '#lib/needs-you/needs-you-ask-contracts.ts';

  /** The artifact itself: a tab for each variant, what the frame is (file, version, sandboxed, width), the live frame filling the space it is given, and the lines that say what changed in it. The frame is reloaded in place when the version or the variant changes. Without a version id to load, it says the preview isn't ready instead of drawing a frame. */
  let {
    artifact,
    variant,
    agent,
    phone,
    comments,
    commenting,
    passages,
    posting,
    postFailed,
    updatedTo,
    proposal,
    onselectvariant,
    onselect,
    oncomment,
    onescape,
    onpostcomment,
    onpostpassage,
  }: {
    artifact: NeedsYouAskArtifact;
    /** The variant showing, `undefined` when the artifact has none. */
    variant: NeedsYouAskArtifact['variants'][number] | undefined;
    agent: string;
    /** Whether the sheet fills a phone, where picking is a tap and the Comment button is how it ends. */
    phone: boolean;
    /** The comments on the artifact, whose pinned ones the frame draws. */
    comments: readonly ArtifactComment[];
    commenting: CommentPickerSvelte;
    /** The passage of a document selected for a comment, and the one a comment is being written on. */
    passages: PassageCommentSvelte;
    posting: boolean;
    postFailed: boolean;
    /** Posts a comment on the element the person picked. Resolves whether Mission Control took it. */
    onpostcomment: (body: string) => Promise<boolean>;
    /** Posts a comment on the passage the person selected. Resolves whether Mission Control took it. */
    onpostpassage: (body: string) => Promise<boolean>;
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
  let reading = $derived(StudioWidths.reads(artifact));

  function forget(variantKey: string): void {
    commenting.forget(variantKey);
    passages.forget(variantKey);
  }

  let focusPin = $derived(
    commenting.focus?.target === 'pin'
      ? { number: commenting.focus.number, tick: commenting.focus.tick }
      : null,
  );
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
  <div class="row">
    <p class="label" data-part="sheet-frame-label">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="4" y="10" width="16" height="11" rx="2" />
        <path d="M8 10V7a4 4 0 0 1 8 0v3" />
      </svg>
      <span>{ArtifactSheetWording.frameLabel(artifact)}</span>
      {#if !reading}
        <span class="width">{ArtifactSheetWording.WIDTH}</span>
      {/if}
    </p>
    {#if variant !== undefined && artifact.versionId !== undefined}
      <button
        type="button"
        class="comment"
        aria-pressed={commenting.pickerOn}
        onclick={() => commenting.toggle()}
      >
        {ArtifactsWording.COMMENT_PHONE}
      </button>
    {/if}
  </div>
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
          width={reading ? null : 420}
          fill
          {onselect}
          {oncomment}
          {onescape}
          picker={commenting.pickerOn}
          pins={ArtifactPins.of({
            comments,
            artifactId: artifact.artifactId,
            variantKey: variant.key,
          })}
          {focusPin}
          textPins={ArtifactTextPins.of({
            comments,
            artifactId: artifact.artifactId,
            variantKey: variant.key,
          })}
          clearSelection={passages.clearTick}
          onloaded={() => forget(variant.key)}
          onclosed={() => forget(variant.key)}
          onpicked={(anchor) =>
            commenting.pick({
              variantKey: variant.key,
              version: artifact.version,
              anchor,
            })}
          onpinsresolved={(report) =>
            commenting.report({ variantKey: variant.key, report })}
          onpin={(number) => commenting.focusThread(number)}
          ontextselected={({ textAnchor, box }) =>
            passages.select({
              variantKey: variant.key,
              version: artifact.version,
              textAnchor,
              box,
            })}
          ontextcleared={() => passages.selectionClearedIn(variant.key)}
          ontextpinsresolved={(report) =>
            passages.report({ variantKey: variant.key, report })}
        />
      {/key}
    {/if}
    {#if passages.selection !== null && passages.selection.variantKey === variant?.key}
      <ArtifactSelectionBar
        quote={passages.selection.textAnchor.quote}
        onbegin={() => passages.begin()}
      />
    {/if}
  </div>
  {#if commenting.pickerOn}
    <div class="picker">
      <ArtifactPickerBar {phone} ondone={() => commenting.turnOff()} />
    </div>
  {/if}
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

{#if commenting.pending !== null && variant !== undefined}
  {@const picked = commenting.pending}
  {@const where = StudioWording.frameTitle(variant, artifact.variants)}
  <ArtifactCommentBottomSheet
    label={ArtifactsWording.commentOn(where)}
    oncancel={() => commenting.cancel()}
  >
    <ArtifactCommentComposer
      {where}
      snippet={picked.anchor.textSnippet}
      {agent}
      version={picked.version}
      {posting}
      failed={postFailed}
      onpost={onpostcomment}
      oncancel={() => commenting.cancel()}
    />
  </ArtifactCommentBottomSheet>
{/if}

{#if passages.pending !== null && variant !== undefined}
  {@const writing = passages.pending}
  {@const where = StudioWording.frameTitle(variant, artifact.variants)}
  <ArtifactCommentBottomSheet
    label={ArtifactsWording.commentOn(where)}
    oncancel={() => passages.cancel()}
  >
    <ArtifactCommentComposer
      {where}
      snippet={writing.textAnchor.quote}
      subject="passage"
      {agent}
      version={writing.version}
      {posting}
      failed={postFailed}
      onpost={onpostpassage}
      oncancel={() => passages.cancel()}
    />
  </ArtifactCommentBottomSheet>
{/if}

<style>
  .stage {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-height: 0;
    padding: var(--space-1) 0 0;
  }

  .row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding-right: var(--space-4);
  }

  .comment {
    flex: none;
    min-width: var(--touch-target);
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    cursor: pointer;
  }

  .comment[aria-pressed='true'] {
    background: var(--ink);
    color: var(--surface);
  }

  .picker {
    padding: 0 var(--space-4);
  }

  .label {
    flex: 1 1 auto;
    min-width: 0;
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
    position: relative;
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
