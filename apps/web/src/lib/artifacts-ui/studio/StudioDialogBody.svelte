<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { onMount, untrack } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import { HttpArtifactComments } from '#lib/api/artifact-comments/http-artifact-comments.ts';
  import { StudioCommentsSvelte } from '#lib/artifacts/studio/studio-comments.svelte.ts';
  import { StudioDecision } from '#lib/artifacts/studio/dialog/studio-decision.ts';
  import type { StudioDialogRequest } from '#lib/artifacts/studio/dialog/studio-dialog.ts';
  import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import { QuestionClosingWording } from '#lib/questions/answering/closing/question-closing-wording.ts';
  import { getQuestionClosings } from '#lib/questions/answering/closing/question-closings-context.ts';
  import { getQuestionDeck } from '#lib/questions/answering/question-deck-context.ts';
  import { getQuestionSender } from '#lib/questions/answering/sending/question-sender-context.ts';
  import { QuestionMarkdown } from '#lib/questions/question-markdown.ts';
  import { QuestionWording } from '#lib/questions/question-wording.ts';
  import Studio from '#lib/artifacts-ui/studio/Studio.svelte';
  import StudioDecisionBar from '#lib/artifacts-ui/studio/StudioDecisionBar.svelte';

  /**
   * Studio on the question a dialog was opened for, answering from the shell's drafts. The question
   * stays on show after it closes elsewhere, saying how, and an answer sent from here closes the
   * dialog once Mission Control has taken it.
   */
  let {
    request,
    onclose,
  }: {
    request: StudioDialogRequest;
    onclose: () => void;
  } = $props();

  const deck = getQuestionDeck();
  const closings = getQuestionClosings();
  const sender = getQuestionSender();
  const stream = getLiveEventStream();
  const questionId = untrack(() => request.questionId);

  function listed(): OpenQuestion | undefined {
    return deck.cards.find(
      (candidate) => candidate.ask.questionId === questionId,
    );
  }

  let held = $state.raw(untrack(listed));
  let live = $derived(listed());
  let card = $derived(live ?? held);
  let draft = $derived(card === undefined ? undefined : deck.draftOf(card));
  let title = $derived(
    QuestionMarkdown.summary(card?.ask.questions[0]?.question ?? ''),
  );
  let now = $state(new Date());
  let studio = $state<ReturnType<typeof Studio>>();

  const browserComments = HttpArtifactComments.inBrowser({
    baseUrl: API_BASE_URL,
  });
  const comments = new StudioCommentsSvelte({
    initial: undefined,
    artifactIds: untrack(() =>
      (card?.ask.artifacts ?? []).map(({ artifactId }) => artifactId),
    ),
    reads: browserComments,
    writes: browserComments,
  });

  let artifact = $derived.by(() => {
    const shown = (card?.ask.artifacts ?? []).filter(
      ({ variants }) => variants.length > 0,
    );
    return (
      shown.find(({ artifactId }) => artifactId === request.artifactId) ??
      shown[0] ??
      null
    );
  });
  let closing = $derived.by(() => {
    if (card === undefined || draft === undefined) return null;
    const agent = QuestionWording.agent(card);
    const closed = closings.closing(questionId);
    if (closed !== null) {
      return QuestionClosingWording.of({
        closed: closed.state,
        reason: closed.reason,
        agent,
      });
    }
    return draft.sendState === 'idle' && closings.sentFromHere(questionId)
      ? StudioWording.sent(agent)
      : null;
  });

  $effect(() => {
    if (live !== undefined) held = live;
  });

  $effect(() => comments.follow(stream));

  onMount(() => {
    void comments.refresh();
    return new ClockRefresh({
      refresh: () => {
        now = new Date();
      },
    }).start();
  });

  /** Ends the comment being written or the picking, and returns whether there was one to end. */
  export function escape(): boolean {
    return studio?.escape() ?? false;
  }

  async function send(): Promise<void> {
    if (card === undefined || draft === undefined) return;
    const sent = draft;
    await sender.send({ question: card, draft: sent });
    const taken =
      sent.sendState === 'idle' &&
      closings.sentFromHere(questionId) &&
      closings.closing(questionId) === null;
    if (taken) onclose();
  }

  function choose(position: number, note: string): void {
    if (draft === undefined || draft.sendState !== 'idle') return;
    draft.choose({ block: 0, option: position, note });
    void send();
  }
</script>

{#snippet decision({ note }: { note: string })}
  {#if card !== undefined && draft !== undefined}
    <StudioDecisionBar
      {card}
      {draft}
      {closing}
      onchoose={(position) => choose(position, note)}
      onretry={() => void send()}
      {onclose}
    />
  {/if}
{/snippet}

<Dialog.Title>
  {#snippet child({ props })}<span {...props} class="title">
      {title}
    </span>{/snippet}
</Dialog.Title>

{#if card !== undefined && draft !== undefined}
  {#key artifact?.artifactId}
    <Studio
      bind:this={studio}
      {card}
      {draft}
      {closing}
      {artifact}
      {comments}
      {now}
      backHref={null}
      onback={onclose}
      onsend={() => void send()}
      onlater={onclose}
      footer={StudioDecision.takes(card.ask) ? decision : undefined}
    />
  {/key}
{/if}

<style>
  .title {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>
