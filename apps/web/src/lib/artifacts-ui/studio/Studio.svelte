<script lang="ts">
  import { untrack } from 'svelte';
  import { CommentPickerSvelte } from '#lib/artifacts/comment-picker.svelte.ts';
  import { PassageCommentSvelte } from '#lib/artifacts/passages/passage-comment.svelte.ts';
  import { ArtifactProposals } from '#lib/artifacts/artifact-proposals.ts';
  import { StudioCommentsSvelte } from '#lib/artifacts/studio/studio-comments.svelte.ts';
  import {
    StudioThreads,
    type StudioThread,
  } from '#lib/artifacts/studio/studio-threads.ts';
  import {
    StudioViewModel,
    type StudioViewChoice,
    type StudioWidth,
  } from '#lib/artifacts/studio/studio-view-model.ts';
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
  }: {
    card: OpenQuestion;
    draft: QuestionDraft;
    closing: QuestionClosingLine | null;
    /** The artifact the frames show, `null` when the question has none. */
    artifact: NeedsYouAskArtifact | null;
    comments: StudioCommentsSvelte;
    now: Date;
    backHref: string;
    /** Called when the back link is followed, before it navigates. */
    onback: () => void;
    onsend: () => void;
    onlater: () => void;
  } = $props();

  const commenting = new CommentPickerSvelte();
  const passages = new PassageCommentSvelte();

  let view = $state<StudioViewChoice>(StudioViewModel.COMPARE);
  let widthChoice = $state<StudioWidth | null>(null);
  let viewing = $state<number | null>(null);
  let proposed = $state<{ kind: 'pick' | 'note'; answers: string } | null>(
    null,
  );
  let proposedNote = $state<string | null>(null);
  let shownLatest = $state(untrack(() => artifact?.version ?? 0));
  /** The version the frames were just reloaded to, set only while they show the newest version so it never stands over an earlier one. */
  let updatedTo = $state<number | null>(null);

  let agent = $derived(QuestionWording.agent(card));
  let locked = $derived(closing !== null || draft.sendState !== 'idle');
  let model = $derived(
    artifact === null
      ? null
      : StudioViewModel.of({
          ask: card.ask,
          artifact,
          view,
          width: widthChoice,
          viewing,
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
      shownVersion: model?.shownVersion ?? artifact?.version ?? 0,
      detached: new Set([...commenting.detached, ...passages.detached]),
    }),
  );

  $effect(() => {
    const latest = artifact?.version ?? 0;
    if (latest === untrack(() => shownLatest)) return;
    shownLatest = latest;
    updatedTo = untrack(() => viewing) === null ? latest : null;
  });

  function chooseVersion(version: number | null): void {
    viewing = version;
    updatedTo = null;
  }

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
      if (filled) proposedNote = text;
      return filled;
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

  function onEscape(event: KeyboardEvent): void {
    if (event.key === 'Escape' && (passages.escape() || commenting.escape())) {
      event.preventDefault();
    }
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

<svelte:window onkeydown={onEscape} />

<div class="studio" data-part="studio">
  <StudioTopBar
    {card}
    {now}
    {backHref}
    {onback}
    {model}
    onview={(choice) => {
      view = choice;
      updatedTo = null;
    }}
    onwidth={(width) => {
      widthChoice = width;
      updatedTo = null;
    }}
    onversion={chooseVersion}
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
        {updatedTo}
        onselect={onSelect}
        oncomment={onComment}
        onchoose={onChoose}
        onlatest={() => chooseVersion(null)}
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
      commentsUnreadable={comments.comments === null}
      posting={comments.posting}
      noteFailed={comments.noteFailed}
      focusedNumber={commenting.focus?.target === 'thread'
        ? commenting.focus.number
        : null}
      focusTick={commenting.focus?.tick ?? 0}
      onselectthread={selectThread}
      onsee={chooseVersion}
      onresolve={resolveThread}
      resolving={comments.resolving}
      resolveFailed={comments.resolveFailed}
      onpostnote={postNote}
      {onsend}
      {onlater}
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
