<script lang="ts">
  import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
  import type { CommentPickerSvelte } from '#lib/artifacts/comment-picker.svelte.ts';
  import type { PassageCommentSvelte } from '#lib/artifacts/passages/passage-comment.svelte.ts';
  import { ArtifactPins } from '#lib/artifacts/artifact-pins.ts';
  import { ArtifactTextPins } from '#lib/artifacts/passages/artifact-text-pins.ts';
  import type {
    StudioFrame,
    StudioModel,
  } from '#lib/artifacts/studio/studio-view-model.ts';
  import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
  import ArtifactCommentComposer from '#lib/artifacts-ui/ArtifactCommentComposer.svelte';
  import ArtifactCommentPopover from '#lib/artifacts-ui/ArtifactCommentPopover.svelte';
  import ArtifactFrame from '#lib/artifacts-ui/ArtifactFrame.svelte';
  import ArtifactPickerBar from '#lib/artifacts-ui/ArtifactPickerBar.svelte';
  import ArtifactSelectionBar from '#lib/artifacts-ui/ArtifactSelectionBar.svelte';
  import SolidIcon from '#lib/shell/SolidIcon.svelte';

  /** The artifact itself: every variant in its own frame, side by side or one alone, each labelled with what it is and what runs it, and each able to propose itself as the choice. The frames are the sandboxed ones the sheet uses, so the agent's HTML can only propose; Dash's rail sends. `onclosedialog` is set in a dialog, which Escape in a frame with nothing to end closes. */
  let {
    model,
    artifactId,
    artifactTitle,
    agent,
    comments,
    commenting,
    passages,
    posting,
    postFailed,
    updatedTo,
    onselect,
    oncomment,
    onchoose,
    onlatest,
    onpostcomment,
    onpostpassage,
    onclosedialog,
  }: {
    model: StudioModel;
    artifactId: string;
    artifactTitle: string;
    agent: string;
    /** The comments on the question's artifacts, whose pinned ones the frames draw. */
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
    /** The version the frames were just updated to, `null` while they have not been. */
    updatedTo: number | null;
    onselect: (optionLabel: string) => void;
    oncomment: (text: string) => void;
    /** “Choose this” on a frame, which proposes the variant and sends nothing. */
    onchoose: (variantKey: string) => void;
    /** Goes back to following the newest version. */
    onlatest: () => void;
    onclosedialog?: (() => void) | undefined;
  } = $props();

  let boxes = $state<Record<string, HTMLElement | null>>({});

  function frameKey(frame: StudioFrame): string {
    return `${frame.versionId ?? 'none'}:${frame.variantKey}`;
  }

  function forget(variantKey: string): void {
    commenting.forget(variantKey);
    passages.forget(variantKey);
  }

  function escapeFromFrame(): void {
    const passageEnded = passages.escape();
    const pickEnded = commenting.escapeFromFrame();
    if (!passageEnded && !pickEnded) onclosedialog?.();
  }

  function pinFocus(): { number: number; tick: number } | null {
    const focus = commenting.focus;
    return focus?.target === 'pin'
      ? { number: focus.number, tick: focus.tick }
      : null;
  }
</script>

<div class="stage" data-part="studio-stage">
  {#if commenting.pickerOn && onclosedialog === undefined}
    <ArtifactPickerBar phone={false} ondone={() => commenting.turnOff()} />
  {/if}
  {#if model.viewingNote !== null || updatedTo !== null}
    <div class="notices" role="status">
      {#if model.viewingNote !== null}
        <p class="notice" data-part="studio-viewing">
          {model.viewingNote}
          <button type="button" class="latest" onclick={onlatest}>
            {StudioWording.backTo(model.latestVersion)}
          </button>
        </p>
      {/if}
      {#if updatedTo !== null}
        <p class="notice" data-part="studio-updated">
          {StudioWording.updatedTo(updatedTo)}
        </p>
      {/if}
    </div>
  {/if}
  <div class="frames" data-view={model.view.kind} data-single={model.single}>
    {#each model.frames as frame (frame.variantKey)}
      {@const picked = commenting.pending}
      {@const offered = passages.selection}
      {@const writing = passages.pending}
      <section
        class="column"
        aria-label={model.single ? frame.title : `Variant ${frame.variantKey}`}
        data-part="studio-frame"
        data-variant={frame.variantKey}
      >
        <div
          class="pane"
          style:width={frame.pixels === null
            ? '100%'
            : `calc(${frame.pixels}px + 2 * var(--border-hairline))`}
        >
          <div class="label">
            <span class="name">{frame.title}</span>
            {#if frame.recommended}
              <span class="badge">{ArtifactsWording.RECOMMENDED}</span>
            {/if}
            <span class="file">
              <SolidIcon name="lock" />
              {frame.file}
            </span>
          </div>
          <div class="box" bind:this={boxes[frame.variantKey]}>
            {#if frame.versionId === null}
              <p class="missing">{ArtifactsWording.THUMBNAIL_MISSING}</p>
            {:else}
              {#key frameKey(frame)}
                <ArtifactFrame
                  versionId={frame.versionId}
                  variantKey={frame.variantKey}
                  title={`${artifactTitle}, ${frame.title}`}
                  width={frame.pixels}
                  fill
                  {onselect}
                  {oncomment}
                  picker={commenting.pickerOn}
                  pins={ArtifactPins.of({
                    comments,
                    artifactId,
                    variantKey: frame.variantKey,
                  })}
                  focusPin={pinFocus()}
                  textPins={ArtifactTextPins.of({
                    comments,
                    artifactId,
                    variantKey: frame.variantKey,
                  })}
                  clearSelection={passages.clearTick}
                  onloaded={() => forget(frame.variantKey)}
                  onclosed={() => forget(frame.variantKey)}
                  onpicked={(anchor) =>
                    commenting.pick({
                      variantKey: frame.variantKey,
                      version: model.shownVersion,
                      anchor,
                    })}
                  onpinsresolved={(report) =>
                    commenting.report({ variantKey: frame.variantKey, report })}
                  onpin={(number) => commenting.focusThread(number)}
                  ontextselected={({ textAnchor, box }) =>
                    passages.select({
                      variantKey: frame.variantKey,
                      version: model.shownVersion,
                      textAnchor,
                      box,
                    })}
                  ontextcleared={() =>
                    passages.selectionClearedIn(frame.variantKey)}
                  ontextpinsresolved={(report) =>
                    passages.report({ variantKey: frame.variantKey, report })}
                  onescape={escapeFromFrame}
                />
              {/key}
            {/if}
            {#if offered !== null && offered.variantKey === frame.variantKey}
              <ArtifactSelectionBar
                quote={offered.textAnchor.quote}
                onbegin={() => passages.begin()}
              />
            {/if}
            {#if writing !== null && writing.variantKey === frame.variantKey}
              {@const rect = boxes[frame.variantKey]?.getBoundingClientRect()}
              {#if rect !== undefined}
                <ArtifactCommentPopover
                  frame={{
                    left: rect.left,
                    top: rect.top,
                    width: rect.width,
                    height: rect.height,
                  }}
                  box={writing.box}
                >
                  <ArtifactCommentComposer
                    where={frame.title}
                    snippet={writing.textAnchor.quote}
                    subject="passage"
                    {agent}
                    version={writing.version}
                    {posting}
                    failed={postFailed}
                    onpost={onpostpassage}
                    oncancel={() => passages.cancel()}
                  />
                </ArtifactCommentPopover>
              {/if}
            {/if}
            {#if picked !== null && picked.variantKey === frame.variantKey}
              {@const rect = boxes[frame.variantKey]?.getBoundingClientRect()}
              {#if rect !== undefined}
                <ArtifactCommentPopover
                  frame={{
                    left: rect.left,
                    top: rect.top,
                    width: rect.width,
                    height: rect.height,
                  }}
                  box={picked.anchor.box}
                >
                  <ArtifactCommentComposer
                    where={frame.title}
                    snippet={picked.anchor.textSnippet}
                    {agent}
                    version={picked.version}
                    {posting}
                    failed={postFailed}
                    onpost={onpostcomment}
                    oncancel={() => commenting.cancel()}
                  />
                </ArtifactCommentPopover>
              {/if}
            {/if}
          </div>
          {#if frame.choosable}
            <div class="footer">
              <button
                type="button"
                class="choose"
                aria-label={`${StudioWording.CHOOSE_THIS}: ${frame.title}`}
                onclick={() => onchoose(frame.variantKey)}
              >
                {StudioWording.CHOOSE_THIS}
              </button>
            </div>
          {/if}
        </div>
      </section>
    {/each}
  </div>
</div>

<style>
  .stage {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
    min-height: 0;
    padding: var(--space-4) var(--space-5) var(--space-5);
    background: var(--faint);
  }

  .notices {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .notice {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-pill);
    background: var(--surface);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
  }

  .latest {
    min-height: 2rem;
    padding: 0 var(--space-2);
    border: 0;
    background: none;
    color: var(--ink);
    font: inherit;
    font-weight: var(--font-weight-semibold);
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }

  .frames {
    display: flex;
    flex: 1 1 auto;
    gap: var(--space-5);
    min-height: 0;
  }

  .column {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    align-items: flex-start;
    min-width: 0;
    min-height: 0;
  }

  .frames[data-single='true'] .column {
    align-items: center;
  }

  .pane {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: var(--space-2);
    max-width: 100%;
    min-height: 0;
  }

  .label {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--font-size-sm);
  }

  .name {
    font-weight: var(--font-weight-semibold);
  }

  .badge {
    padding: 0 var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--ink);
    color: var(--surface);
    font-size: var(--font-size-2xs);
    font-weight: var(--font-weight-semibold);
  }

  .file {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    margin-left: auto;
    color: var(--ink-muted);
    font-family: var(--font-mono);
    font-size: var(--font-size-2xs);
  }

  .file :global(svg) {
    width: 0.75rem;
    height: 0.75rem;
  }

  .box {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
    border: var(--border-hairline) dashed var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
  }

  .missing {
    padding: var(--space-4);
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .footer {
    display: flex;
    flex: none;
    justify-content: flex-end;
  }

  .choose {
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  .choose:hover {
    background: var(--faint);
  }
</style>
