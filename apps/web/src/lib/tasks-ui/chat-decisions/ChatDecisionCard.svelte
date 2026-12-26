<script lang="ts">
  import type { ChatQuestion } from '#lib/api/tasks/task-chat-contracts.ts';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import { QuestionCardClosingSvelte } from '#lib/questions/answering/closing/question-card-closing.svelte.ts';
  import { getQuestionClosings } from '#lib/questions/answering/closing/question-closings-context.ts';
  import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';
  import { getQuestionDeck } from '#lib/questions/answering/question-deck-context.ts';
  import type { QuestionAnswerEntry } from '#lib/questions/answering/question-answer-contracts.ts';
  import { PermissionWording } from '#lib/questions/permission/permission-wording.ts';
  import OpenChatDecision from '#lib/tasks-ui/chat-decisions/OpenChatDecision.svelte';
  import { ChatDecisionAnchor } from '#lib/tasks/chat/decisions/chat-decision-anchor.ts';
  import { ChatDecisions } from '#lib/tasks/chat/decisions/chat-decisions.ts';

  /**
   * One question the chat's agent asked, where it was asked. While open it is the card Needs you
   * shows, from the same deck and drafts; once answered or closed, here or anywhere else, it folds
   * to its header and the answer.
   */
  let {
    question,
    keys,
  }: {
    question: ChatQuestion;
    /**
     * Whether this card takes the keys 1 to 4.
     */
    keys: boolean;
  } = $props();

  const deck = getQuestionDeck();
  const closings = getQuestionClosings();

  let card = $derived(
    deck.cards.find(
      (candidate) => candidate.ask.questionId === question.questionId,
    ),
  );
  let draft = $derived(card === undefined ? undefined : deck.draftOf(card));
  /**
   * The card and draft last drawn open, kept to read what was sent once the deck lets them go.
   */
  let drawn = $state.raw<{
    card: OpenQuestion;
    draft: QuestionDraft;
  } | null>(null);
  $effect.pre(() => {
    if (card !== undefined && draft !== undefined) drawn = { card, draft };
  });

  const cardClosing = new QuestionCardClosingSvelte({
    card: () => card,
    draft: () => draft,
    closings,
  });
  $effect(() => {
    if (card?.ask.permission === undefined) return;
    return cardClosing.start();
  });

  let closed = $derived(closings.closing(question.questionId));
  let sent = $derived(
    card === undefined &&
      drawn !== null &&
      closings.sentFromHere(question.questionId)
      ? sentBy(drawn.draft)
      : null,
  );
  let outcome = $derived(
    ChatDecisions.outcome({
      question,
      closed: closed?.state ?? null,
      sent,
      expired: cardClosing.closing?.kind === 'expired',
    }),
  );
  let open = $derived(
    outcome === null && card !== undefined && draft !== undefined,
  );

  function sentBy(held: QuestionDraft): QuestionAnswerEntry[] {
    const { decision } = held;
    if (decision === null) return held.answers();
    return [{ selected: [PermissionWording.summary(decision.behavior)] }];
  }
</script>

<div
  id={ChatDecisionAnchor.id(question.questionId)}
  class="decision"
  class:open
  data-part="chat-decision"
  data-state={outcome === null ? 'open' : 'answered'}
>
  {#if open && card !== undefined && draft !== undefined}
    <OpenChatDecision {card} {draft} {keys} clock={cardClosing.now} />
  {:else}
    <p class="folded">
      <span class="chip">{question.header}</span>
      {#if outcome !== null}
        <span class="answer" data-part="chat-decision-answer">{outcome}</span>
      {/if}
    </p>
  {/if}
</div>

<style>
  .decision {
    min-width: 0;
    padding: var(--space-2) var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    background: var(--surface);
  }

  .open {
    display: grid;
    gap: var(--space-3);
    padding: var(--space-4);
    border-color: var(--warn);
  }

  .folded {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    margin: 0;
  }

  .chip {
    flex: none;
    padding: 1px var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--faint);
    font-size: var(--font-size-2xs);
    font-weight: var(--font-weight-semibold);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .answer {
    min-width: 0;
    overflow: hidden;
    font-size: var(--font-size-sm);
    white-space: nowrap;
    text-overflow: ellipsis;
  }
</style>
