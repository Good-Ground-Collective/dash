<script lang="ts">
  import { type Snippet, untrack } from 'svelte';
  import { CommentPickerSvelte } from '#lib/artifacts/comment-picker.svelte.ts';
  import { PassageCommentSvelte } from '#lib/artifacts/passages/passage-comment.svelte.ts';
  import { ArtifactProposals } from '#lib/artifacts/artifact-proposals.ts';
  import { StudioCommentsSvelte } from '#lib/artifacts/studio/studio-comments.svelte.ts';
  import { StudioViewChoicesSvelte } from '#lib/artifacts/studio/studio-view-choices.svelte.ts';
  import {
    StudioThreads,
    type StudioThread,
  } from '#lib/artifacts/studio/studio-threads.ts';
  import { StudioViewModel } from '#lib/artifacts/studio/studio-view-model.ts';
  import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';
  import type { NeedsYouAskArtifact } from '#lib/needs-you/needs-you-ask-contracts.ts';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import type { QuestionClosingLine } from '#lib/questions/answering/closing/question-closing-wording.ts';
  import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';
  import { QuestionWording } from '#lib/questions/question-wording.ts';
  import StudioRail from '#lib/artifacts-ui/studio/StudioRail.svelte';
  import StudioStage from '#lib/artifacts-ui/studio/StudioStage.svelte';
  import StudioTopBar from '#lib/artifacts-ui/studio/StudioTopBar.svelte';

  /** Studio, for a screen wide enough to compare: the variants of a question's artifact side by side or one alone, at the compact or the wide width and at any version, with the question, its comments and Send in a rail beside them. The artifact can only propose: “Choose this” and a pick from inside a frame fill in the rail, and nothing goes to the agent until the person presses Send. The view, width and version are the person's to choose, and a new version of the artifact reloads the frames where they are, keeping the draft and what was chosen. */
  let {
    card,
    draft,
    closing,
    artifact,
    comments,
    now,
    backHref,
    onback,
    onsend,
    onlater,
    footer,
  }: {
    card: OpenQuestion;
    draft: QuestionDraft;
    closing: QuestionClosingLine | null;
    /** The artifact the frames show, `null` when the question has none. */
    artifact: NeedsYouAskArtifact | null;
    comments: StudioCommentsSvelte;
    now: Date;
    /** `null` when Studio is in a dialog, which closes where the page would go back. */
    backHref: string | null;
    /** Called when the back link is followed, before it navigates, or the dialog is closed. */
    onback: () => void;
    onsend: () => void;
    onlater: () => void;
    /** Buttons that answer with one press, given what the general note field holds. */
    footer?: Snippet<[{ note: string }]> | undefined;
  } = $props();

  const commenting = new CommentPickerSvelte();
  const passages = new PassageCommentSvelte();

  const choices = new StudioViewChoicesSvelte({
    latest: untrack(() => artifact?.version ?? 0),
  });

  let proposed = $state<{ kind: 'pick' | 'note'; answers: string } | null>(
    null,
  );
  let proposedNote = $state<string | null>(null);
  let note = $state('');

  let agent = $derived(QuestionWording.agent(card));
  let locked = $derived(closing !== null || draft.sendState !== 'idle');
  let model = $derived(
    artifact === null
      ? null
      : StudioViewModel.of({
          ask: card.ask,
          artifact,
          view: choices.view,
          width: choices.width,
          viewing: choices.viewing,
        }),
  );
  let proposal = $derived(
    proposed !== null && proposed.answers === JSON.stringify(draft.answers())
      ? proposed.kind
      : null,
  );
  let threads = $derived(
    StudioThreads.of({
      comments: comments.comments ?? [],
      artifactId: artifact?.artifactId ?? '',
      variants: artifact?.variants ?? [],
      agent,
      inDialog: backHref === null,
      shownVersion: model?.shownVersion ?? artifact?.version ?? 0,
      detached: new Set([...commenting.detached, ...passages.detached]),
    }),
  );

  $effect(() => {
    const latest = artifact?.version ?? 0;
    untrack(() => choices.follow(latest));
  });

  function propose(kind: 'pick' | 'note', apply: () => boolean): void {
    if (locked) return;
    if (apply()) {
      proposed = { kind, answers: JSON.stringify(draft.answers()) };
    }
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
      if (!filled) return false;
      const noteFree = note.trim() === '' || note === proposedNote;
      if (footer !== undefined && noteFree) note = text;
      proposedNote = text;
      return true;
    });
  }

  function onChoose(variantKey: string): void {
    if (artifact === null) return;
    propose('pick', () =>
      ArtifactProposals.pickVariant({
        ask: card.ask,
        draft,
        ref: { artifactId: artifact.artifactId, variantKey },
      }),
    );
  }

  $effect(() => {
    void commenting.pending;
    void passages.pending;
    comments.clearCommentFailure();
  });

  function postComment(body: string): Promise<boolean> {
    if (artifact === null) return Promise.resolve(false);
    return commenting.postPick({
      comments,
      artifactId: artifact.artifactId,
      body,
    });
  }

  function postPassageComment(body: string): Promise<boolean> {
    if (artifact === null) return Promise.resolve(false);
    return passages.postPending({
      comments,
      artifactId: artifact.artifactId,
      body,
    });
  }

  function selectThread(thread: StudioThread): void {
    if (thread.pinned) commenting.focusPin(thread.number);
  }

  function resolveThread(thread: StudioThread): void {
    if (artifact === null) return;
    void comments.resolve({
      artifactId: artifact.artifactId,
      commentId: thread.id,
    });
  }

  /** Ends the comment being written or the picking, and returns whether there was one to end. */
  export function escape(): boolean {
    return passages.escape() || commenting.escape();
  }

  function onEscape(event: KeyboardEvent): void {
    if (event.key === 'Escape' && escape()) event.preventDefault();
  }

  function postNote(body: string): Promise<boolean> {
    if (artifact === null || model === null) return Promise.resolve(false);
    return comments.postNote({
      artifactId: artifact.artifactId,
      version: model.shownVersion,
      body,
    });
  }
</script>

<svelte:window onkeydown={backHref === null ? undefined : onEscape} />

{#snippet railFooter()}
  {@render footer?.({ note })}
{/snippet}

<div class="studio" data-part="studio">
  <StudioTopBar
    {card}
    {now}
    {backHref}
    {onback}
    {model}
    onview={(choice) => choices.showView(choice)}
    onwidth={(width) => choices.showWidth(width)}
    onversion={(version) => choices.showVersion(version)}
    picking={commenting.pickerOn}
    ontogglepicker={() => commenting.toggle()}
  />
  <div class="body">
    {#if artifact !== null && model !== null}
      <StudioStage
        {model}
        artifactId={artifact.artifactId}
        artifactTitle={artifact.title}
        {agent}
        comments={comments.comments ?? []}
        {commenting}
        {passages}
        posting={comments.posting}
        postFailed={comments.commentFailed}
        onpostcomment={postComment}
        onpostpassage={postPassageComment}
        updatedTo={choices.updatedTo}
        onselect={onSelect}
        oncomment={onComment}
        onchoose={onChoose}
        onlatest={() => choices.showVersion(null)}
        onclosedialog={backHref === null ? onback : undefined}
      />
    {:else}
      <p class="none">{StudioWording.NO_ARTIFACT}</p>
    {/if}
    <StudioRail
      {card}
      {draft}
      {closing}
      {proposal}
      {threads}
      commentsUnreadable={comments.unreadable}
      posting={comments.posting}
      noteFailed={comments.noteFailed}
      focusedNumber={commenting.focus?.target === 'thread'
        ? commenting.focus.number
        : null}
      focusTick={commenting.focus?.tick ?? 0}
      onselectthread={selectThread}
      onsee={(version) => choices.showVersion(version)}
      onresolve={resolveThread}
      resolving={comments.resolving}
      resolveFailed={comments.resolveFailed}
      onpostnote={postNote}
      {onsend}
      {onlater}
      footer={footer === undefined ? undefined : railFooter}
      inDialog={backHref === null}
      bind:note
    />
  </div>
</div>

<style>
  .studio {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: var(--bg);
  }

  .body {
    display: flex;
    flex: 1 1 auto;
    min-height: 0;
  }

  .none {
    flex: 1 1 auto;
    padding: var(--space-6);
    background: var(--faint);
    color: var(--ink-muted);
  }
</style>
