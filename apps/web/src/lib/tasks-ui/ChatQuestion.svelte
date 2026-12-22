<script lang="ts">
  import { onMount } from 'svelte';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import { QuestionCardClosingSvelte } from '#lib/questions/answering/closing/question-card-closing.svelte.ts';
  import { getQuestionClosings } from '#lib/questions/answering/closing/question-closings-context.ts';
  import { getQuestionDeck } from '#lib/questions/answering/question-deck-context.ts';
  import { getQuestionSender } from '#lib/questions/answering/sending/question-sender-context.ts';
  import { QuestionWording } from '#lib/questions/question-wording.ts';
  import PermissionAnswerBar from '#lib/questions-ui/PermissionAnswerBar.svelte';
  import PermissionCard from '#lib/questions-ui/PermissionCard.svelte';
  import QuestionAnswerBar from '#lib/questions-ui/QuestionAnswerBar.svelte';
  import QuestionCard from '#lib/questions-ui/QuestionCard.svelte';

  /** The question a chat's agent is waiting on, in the chat. It is the card Needs you shows, answered from the same drafts through the same sender, so answering here settles it there and answering there settles it here. Only the newest open question is drawn, the first of `questionIds`, because the card listens for the keys 1 to 4. Later folds it away until the person asks for it back. */
  let { questionIds }: { questionIds: readonly string[] } = $props();

  const deck = getQuestionDeck();
  const closings = getQuestionClosings();
  const sender = getQuestionSender();
  let now = $state(new Date());
  let folded = $state(false);

  // `questionIds` come newest first: Mission Control lists a chat's open questions by `openedAt` descending
  // (apps/mission-control/src/questions/repositories/agent-questions/drizzle-agent-question-repository.ts:120).
  // The drawn card is the first of them the deck holds, not the deck's own order.
  let card = $derived(
    questionIds
      .map((questionId) =>
        deck.cards.find((candidate) => candidate.ask.questionId === questionId),
      )
      .find((candidate) => candidate !== undefined),
  );
  let draft = $derived(card === undefined ? undefined : deck.draftOf(card));
  const cardClosing = new QuestionCardClosingSvelte({
    card: () => card,
    draft: () => draft,
    closings,
  });
  let closing = $derived(cardClosing.closing);
  let permission = $derived(card?.ask.permission);

  $effect(() => {
    if (permission === undefined) return;
    return cardClosing.start();
  });

  onMount(() =>
    new ClockRefresh({
      refresh: () => {
        now = new Date();
      },
    }).start(),
  );
</script>

{#if card !== undefined && draft !== undefined}
  <section
    class="question"
    aria-label="Question from the agent"
    data-part="chat-question"
  >
    {#if folded}
      <p class="folded">
        A question is waiting in Needs you.
        <button type="button" class="show" onclick={() => (folded = false)}>
          Show it here
        </button>
      </p>
    {:else}
      {#key card.ask.questionId}
        {#if permission !== undefined}
          <PermissionCard
            question={card}
            {now}
            clock={cardClosing.now}
            struck={closing?.nobodyWaiting ?? false}
          />
          <PermissionAnswerBar
            {draft}
            {closing}
            onSend={() => sender.send({ question: card, draft })}
            onLater={() => (folded = true)}
            onMoveOn={() => (folded = true)}
            lastCard={true}
          />
        {:else}
          <QuestionCard question={card} {now} {draft} {closing} />
          <QuestionAnswerBar
            agent={QuestionWording.agent(card)}
            {draft}
            {closing}
            onSend={() => sender.send({ question: card, draft })}
            onLater={() => (folded = true)}
            onMoveOn={() => (folded = true)}
            lastCard={true}
          />
        {/if}
      {/key}
    {/if}
  </section>
{/if}

<style>
  .question {
    display: grid;
    gap: var(--space-3);
    min-width: 0;
    padding: var(--space-4);
    border: var(--border-hairline) solid var(--warn);
    border-radius: var(--radius-panel);
    background: var(--surface);
  }

  .folded {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    margin: 0;
    color: var(--ink-muted);
  }

  .show {
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: none;
    color: var(--ink);
    cursor: pointer;
  }
</style>
