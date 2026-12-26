<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import { API_BASE_URL } from '$app/env/public';
  import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
  import { HttpArtifactComments } from '#lib/api/artifact-comments/http-artifact-comments.ts';
  import type { ArtifactLibraryDetail } from '#lib/api/artifacts/artifact-library-contracts.ts';
  import { CommentPickerSvelte } from '#lib/artifacts/comment-picker.svelte.ts';
  import { ArtifactLibraryView } from '#lib/artifacts/library/artifact-library-view.ts';
  import { ArtifactLibraryWording } from '#lib/artifacts/library/artifact-library-wording.ts';
  import { PassageCommentSvelte } from '#lib/artifacts/passages/passage-comment.svelte.ts';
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
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { getNeedsYouFeed } from '#lib/needs-you/needs-you-feed-context.ts';
  import ArtifactPageBar from '#lib/artifacts-ui/library/ArtifactPageBar.svelte';
  import StudioNoteField from '#lib/artifacts-ui/studio/StudioNoteField.svelte';
  import StudioStage from '#lib/artifacts-ui/studio/StudioStage.svelte';
  import StudioThreadList from '#lib/artifacts-ui/studio/StudioThreadList.svelte';

  /** One artifact on its own page, with no question around it: the variants of the version the person picked, at the width they picked, in the same sandboxed frames Studio draws, with the comments below and a field for a general note. The newest accepted version shows until another is chosen, and one that arrives while a comment on a frame is being written waits until that is posted or dropped, unless the person chooses a version after starting that comment. The comment stays on the version it was started on. A comment goes to the agent as it is posted, there being no answer to send. A phone starts on one variant, as two do not fit side by side. Once it is open in the browser, the artifact's “to look at” card is marked as seen, which is an explicit request and not part of loading the page. */
  let {
    artifact: detail,
    comments: initialComments,
  }: {
    artifact: ArtifactLibraryDetail;
    /** `null` when Mission Control could not send the comments. */
    comments: ArtifactComment[] | null;
  } = $props();

  const stream = getLiveEventStream();
  const needsYou = getNeedsYouFeed();
  const phone = new MediaQuery('width < 40rem', false);
  const commenting = new CommentPickerSvelte();
  const passages = new PassageCommentSvelte();
  const browserComments = HttpArtifactComments.inBrowser({
    baseUrl: API_BASE_URL,
  });
  const comments = new StudioCommentsSvelte({
    initial: untrack(() => initialComments),
    artifactIds: untrack(() => [detail.artifactId]),
    reads: browserComments,
    writes: browserComments,
  });

  let now = $state(new Date());
  let view = $state<StudioViewChoice | null>(null);
  let widthChoice = $state<StudioWidth | null>(null);
  let viewing = $state<number | null>(null);
  let overridden = $state.raw<readonly unknown[]>([]);

  let artifact = $derived(ArtifactLibraryView.asked(detail));
  let agent = $derived(detail.agent ?? 'the agent');
  let firstVariant = $derived(artifact?.variants[0]?.key ?? null);
  let openComments = $derived([commenting.pending, passages.pending]);
  let writingOn = $derived(
    openComments.find(
      (comment) => comment !== null && !overridden.includes(comment),
    )?.version ?? null,
  );
  let shownView = $derived(
    view ??
      (phone.current && firstVariant !== null
        ? { kind: 'variant' as const, variantKey: firstVariant }
        : StudioViewModel.COMPARE),
  );
  let model = $derived(
    artifact === null
      ? null
      : StudioViewModel.of({
          ask: { questions: [] },
          artifact,
          view: shownView,
          width: widthChoice,
          viewing: viewing ?? writingOn,
        }),
  );
  let threads = $derived(
    StudioThreads.of({
      comments: comments.comments ?? [],
      artifactId: detail.artifactId,
      variants: artifact?.variants ?? [],
      agent,
      shownVersion: model?.shownVersion ?? 0,
      detached: new Set([...commenting.detached, ...passages.detached]),
    }),
  );
  let byline = $derived(
    [
      ArtifactLibraryWording.kind(
        ArtifactLibraryView.kindOf({
          detail,
          viewing: model?.shownVersion ?? null,
        }),
      ),
      ArtifactLibraryWording.byline({
        agent: detail.agent,
        ticket: ArtifactLibraryView.ticketOf(detail),
        at: detail.versions.at(-1)?.reportedAt ?? now,
        now,
      }),
    ].join(' · '),
  );
  let questionHref = $derived(
    detail.openQuestionId === null
      ? null
      : `/questions/${detail.openQuestionId}?artifact=${detail.artifactId}`,
  );

  $effect(() => comments.follow(stream));

  $effect(() => {
    void commenting.pending;
    void passages.pending;
    comments.clearCommentFailure();
  });

  $effect(() => needsYou.watchArtifactOpen({ artifactId: detail.artifactId }));

  onMount(() =>
    new ClockRefresh({
      refresh: () => {
        now = new Date();
      },
    }).start(),
  );

  function chooseVersion(version: number | null): void {
    viewing = version;
    overridden = openComments;
  }

  function postComment(body: string): Promise<boolean> {
    return commenting.postPick({
      comments,
      artifactId: detail.artifactId,
      body,
    });
  }

  function postPassageComment(body: string): Promise<boolean> {
    return passages.postPending({
      comments,
      artifactId: detail.artifactId,
      body,
    });
  }

  function postNote(body: string): Promise<boolean> {
    if (model === null) return Promise.resolve(false);
    return comments.postNote({
      artifactId: detail.artifactId,
      version: model.shownVersion,
      body,
    });
  }

  function selectThread(thread: StudioThread): void {
    if (thread.pinned) commenting.focusPin(thread.number);
  }

  function resolveThread(thread: StudioThread): void {
    void comments.resolve({
      artifactId: detail.artifactId,
      commentId: thread.id,
    });
  }

  function onEscape(event: KeyboardEvent): void {
    if (event.key === 'Escape' && (passages.escape() || commenting.escape())) {
      event.preventDefault();
    }
  }
</script>

<svelte:window onkeydown={onEscape} />

<div class="page" data-part="artifact-page">
  {#if artifact === null || model === null}
    <p class="notice" role="alert">{ArtifactLibraryWording.PAGE_FAILED}</p>
  {:else}
    <ArtifactPageBar
      title={artifact.title}
      {byline}
      {questionHref}
      {model}
      onview={(choice) => {
        view = choice;
      }}
      onwidth={(width) => {
        widthChoice = width;
      }}
      onversion={chooseVersion}
      picking={commenting.pickerOn}
      ontogglepicker={() => commenting.toggle()}
    />
    <div class="stage">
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
        updatedTo={null}
        onselect={() => undefined}
        oncomment={() => undefined}
        onchoose={() => undefined}
        onlatest={() => chooseVersion(null)}
      />
    </div>
    <section class="comments" aria-label={ArtifactLibraryWording.COMMENTS}>
      <h2>{StudioWording.commentsHeading(threads.length)}</h2>
      <StudioThreadList
        {threads}
        unreadable={comments.comments === null}
        focusedNumber={commenting.focus?.target === 'thread'
          ? commenting.focus.number
          : null}
        focusTick={commenting.focus?.tick ?? 0}
        onselect={selectThread}
        onsee={chooseVersion}
        onresolve={resolveThread}
        resolving={comments.resolving}
        resolveFailed={comments.resolveFailed}
      />
      <StudioNoteField
        {agent}
        posting={comments.posting}
        failed={comments.noteFailed}
        onpost={postNote}
      />
    </section>
  {/if}
</div>

<style>
  .page {
    display: grid;
    gap: var(--space-4);
    min-width: 0;
  }

  .stage {
    display: flex;
    flex-direction: column;
    height: clamp(24rem, 70dvh, 52rem);
    min-width: 0;
    overflow: hidden;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
  }

  .comments {
    display: grid;
    gap: var(--space-3);
    min-width: 0;
    padding: var(--space-4);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  h2 {
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
  }

  .notice {
    padding: var(--space-4);
    color: var(--ink-muted);
  }
</style>
