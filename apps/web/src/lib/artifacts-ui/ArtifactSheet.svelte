<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { untrack } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import { API_BASE_URL } from '$app/env/public';
  import { HttpArtifactComments } from '#lib/api/artifact-comments/http-artifact-comments.ts';
  import { CommentPickerSvelte } from '#lib/artifacts/comment-picker.svelte.ts';
  import { PassageCommentSvelte } from '#lib/artifacts/passages/passage-comment.svelte.ts';
  import { ArtifactProposals } from '#lib/artifacts/artifact-proposals.ts';
  import { ArtifactSheetWording } from '#lib/artifacts/artifact-sheet-wording.ts';
  import { StudioCommentsSvelte } from '#lib/artifacts/studio/studio-comments.svelte.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import ArtifactSheetChoices from '#lib/artifacts-ui/ArtifactSheetChoices.svelte';
  import ArtifactSheetHeader from '#lib/artifacts-ui/ArtifactSheetHeader.svelte';
  import ArtifactSheetStage from '#lib/artifacts-ui/ArtifactSheetStage.svelte';
  import type { NeedsYouAskArtifact } from '#lib/needs-you/needs-you-ask-contracts.ts';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import type { QuestionClosingLine } from '#lib/questions/answering/closing/question-closing-wording.ts';
  import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';
  import { QuestionWording } from '#lib/questions/question-wording.ts';
  import QuestionAnswerBar from '#lib/questions-ui/QuestionAnswerBar.svelte';

  /** The live artifact of one question in a compact container, with Dash's answer controls pinned under it. On a desktop screen it is a drawer from the bottom-left corner over a scrim; below 40rem it is the whole screen. The artifact can only propose: a pick or a note it sends fills in the controls, and the person presses Send. A new version of the artifact reloads the frame where it is. */
  let {
    card,
    draft,
    closing,
    artifact,
    initialVariantKey,
    position,
    total,
    studioHref,
    onBack,
    onClose,
    onSend,
    onLater,
  }: {
    card: OpenQuestion;
    draft: QuestionDraft;
    closing: QuestionClosingLine | null;
    artifact: NeedsYouAskArtifact;
    initialVariantKey: string;
    /** Where the question sits among the open ones, from 0. */
    position: number;
    total: number;
    studioHref: string;
    onBack: () => void;
    onClose: () => void;
    onSend: () => void;
    onLater: () => void;
  } = $props();

  const phone = new MediaQuery('width < 40rem', false);
  const stream = getLiveEventStream();
  const browserComments = HttpArtifactComments.inBrowser({
    baseUrl: API_BASE_URL,
  });
  const comments = new StudioCommentsSvelte({
    initial: null,
    artifactIds: [untrack(() => artifact.artifactId)],
    reads: browserComments,
    writes: browserComments,
  });
  const commenting = new CommentPickerSvelte();
  const passages = new PassageCommentSvelte();

  let chosenKey = $state(untrack(() => initialVariantKey));
  let shownVersion = $state(untrack(() => artifact.version));
  let updatedTo = $state<number | null>(null);
  let proposal = $state<'pick' | 'note' | null>(null);
  let proposedNote = $state<string | null>(null);
  let contextOpen = $state(false);

  let variant = $derived(
    artifact.variants.find((candidate) => candidate.key === chosenKey) ??
      artifact.variants[0],
  );
  let agent = $derived(QuestionWording.agent(card));
  let locked = $derived(closing !== null || draft.sendState !== 'idle');

  $effect(() => comments.follow(stream));

  $effect(() => {
    const version = artifact.version;
    if (version === untrack(() => shownVersion)) return;
    shownVersion = version;
    updatedTo = version;
  });

  function propose(kind: 'pick' | 'note', apply: () => boolean): void {
    if (locked) return;
    if (apply()) proposal = kind;
  }

  $effect(() => {
    void commenting.pending;
    void passages.pending;
    comments.clearCommentFailure();
  });

  function postComment(body: string): Promise<boolean> {
    return commenting.postPick({
      comments,
      artifactId: artifact.artifactId,
      body,
    });
  }

  function postPassageComment(body: string): Promise<boolean> {
    return passages.postPending({
      comments,
      artifactId: artifact.artifactId,
      body,
    });
  }

  function onSelect(optionLabel: string): void {
    propose('pick', () =>
      ArtifactProposals.pick({ ask: card.ask, draft, optionLabel }),
    );
  }

  function onComment(text: string): void {
    propose('note', () => {
      const filled = ArtifactProposals.note({
        draft,
        text,
        previous: proposedNote,
      });
      if (filled) proposedNote = text;
      return filled;
    });
  }
</script>

<Dialog.Root
  open={true}
  onOpenChange={(open) => {
    if (!open) onClose();
  }}
>
  <Dialog.Portal>
    <Dialog.Overlay>
      {#snippet child({ props })}
        <div {...props} class="scrim"></div>
      {/snippet}
    </Dialog.Overlay>
    <Dialog.Content
      onEscapeKeydown={(event) => {
        if (passages.escape() || commenting.escape()) event.preventDefault();
      }}
    >
      {#snippet child({ props })}
        <div {...props} class="sheet" data-part="artifact-sheet">
          <Dialog.Title>
            {#snippet child({ props: titleProps })}
              <h2 {...titleProps} class="visually-hidden">
                {ArtifactSheetWording.title(card.ask)}
              </h2>
            {/snippet}
          </Dialog.Title>

          <div class="bar">
            <button
              type="button"
              class="control"
              aria-label={ArtifactSheetWording.BACK_LABEL}
              onclick={onBack}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>
            <span class="counter" aria-live="polite">
              {ArtifactSheetWording.position({ position, total })}
            </span>
            <span class="spacer"></span>
            {#if phone.current}
              <button
                type="button"
                class="text-control"
                aria-expanded={contextOpen}
                onclick={() => (contextOpen = !contextOpen)}
              >
                {contextOpen
                  ? ArtifactSheetWording.HIDE_CONTEXT
                  : ArtifactSheetWording.SHOW_CONTEXT}
              </button>
            {:else}
              <a class="text-control" href={studioHref}>
                {ArtifactSheetWording.STUDIO}
              </a>
            {/if}
            <Dialog.Close>
              {#snippet child({ props: closeProps })}
                <button
                  {...closeProps}
                  type="button"
                  class="control"
                  aria-label={ArtifactSheetWording.CLOSE}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              {/snippet}
            </Dialog.Close>
          </div>

          <ArtifactSheetHeader
            {card}
            phone={phone.current}
            {contextOpen}
            ontogglecontext={() => (contextOpen = !contextOpen)}
          />

          <ArtifactSheetStage
            {artifact}
            {variant}
            {agent}
            phone={phone.current}
            comments={comments.comments ?? []}
            {commenting}
            {passages}
            posting={comments.posting}
            postFailed={comments.commentFailed}
            onpostcomment={postComment}
            onpostpassage={postPassageComment}
            {updatedTo}
            {proposal}
            onselectvariant={(key) => (chosenKey = key)}
            onselect={onSelect}
            oncomment={onComment}
            onescape={() => {
              const endedPassage = passages.escape();
              const endedPick = commenting.escapeFromFrame();
              if (!endedPassage && !endedPick) onClose();
            }}
          />

          <div class="controls" data-part="sheet-controls">
            <div class="choices">
              <ArtifactSheetChoices
                ask={card.ask}
                {draft}
                {locked}
                onchange={() => (proposal = null)}
              />
            </div>
            <QuestionAnswerBar {agent} {draft} {closing} {onSend} {onLater} />
          </div>
        </div>
      {/snippet}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: var(--z-scrim);
    background: var(--scrim);
  }

  .sheet {
    position: fixed;
    inset: 12px auto 12px 12px;
    z-index: var(--z-popover);
    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    width: min(26.25rem, calc(100% - 24px));
    overflow: hidden;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    background: var(--surface);
    box-shadow: var(--shadow-float);
  }

  .bar {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-2);
    border-bottom: var(--border-divider) solid var(--line-divider);
  }

  .spacer {
    flex: 1 1 auto;
  }

  .control {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: var(--touch-target);
    height: var(--touch-target);
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    cursor: pointer;
  }

  .control:hover {
    background: var(--faint);
  }

  .control svg {
    width: 1rem;
    height: 1rem;
    fill: none;
    stroke: var(--ink);
    stroke-width: 2;
  }

  .counter {
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .text-control {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    text-decoration: none;
    cursor: pointer;
  }

  .text-control:hover {
    background: var(--faint);
  }

  .controls {
    display: flex;
    flex-direction: column;
    grid-row: 4;
    min-height: 0;
    max-height: 45dvh;
  }

  .choices {
    min-height: 0;
    padding: var(--space-2) var(--space-4) 0;
    overflow-y: auto;
  }

  @media (width < 40rem) {
    .sheet {
      inset: 0;
      width: 100%;
      height: 100dvh;
      border: 0;
      border-radius: 0;
    }

    .bar {
      padding-top: calc(var(--space-1) + env(safe-area-inset-top));
    }
  }
</style>
