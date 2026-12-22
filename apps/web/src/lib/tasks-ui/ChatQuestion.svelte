<script lang="ts">
  import { onMount } from 'svelte';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import { QuestionClosingWording } from '#lib/questions/answering/closing/question-closing-wording.ts';
  import { getQuestionClosings } from '#lib/questions/answering/closing/question-closings-context.ts';
  import { getQuestionDeck } from '#lib/questions/answering/question-deck-context.ts';
  import { getQuestionSender } from '#lib/questions/answering/sending/question-sender-context.ts';
  import { PermissionClockSvelte } from '#lib/questions/permission/permission-clock.svelte.ts';
  import { PermissionExpiry } from '#lib/questions/permission/permission-expiry.ts';
  import { QuestionWording } from '#lib/questions/question-wording.ts';
  import PermissionAnswerBar from '#lib/questions-ui/PermissionAnswerBar.svelte';
  import PermissionCard from '#lib/questions-ui/PermissionCard.svelte';
  import QuestionAnswerBar from '#lib/questions-ui/QuestionAnswerBar.svelte';
  import QuestionCard from '#lib/questions-ui/QuestionCard.svelte';

  /** The question a chat's agent is waiting on, in the chat. It is the card Needs you shows, answered from the same drafts through the same sender, so answering here settles it there and answering there settles it here. Only the newest open question is drawn, because the card listens for the keys 1 to 4. Later folds it away until the person asks for it back. */
  let { questionIds }: { questionIds: readonly string[] } = $props();

  const deck = getQuestionDeck();
  const closings = getQuestionClosings();
  const sender = getQuestionSender();
  const clock = new PermissionClockSvelte();
  let now = $state(new Date());
  let folded = $state(false);

  let card = $derived(
    deck.cards.find((candidate) =>
      questionIds.includes(candidate.ask.questionId),
    ),
  );
  let draft = $derived(card === undefined ? undefined : deck.draftOf(card));
  let closed = $derived(
    card === undefined ? null : closings.closing(card.ask.questionId),
  );
  let permission = $derived(card?.ask.permission);
  let expired = $derived(
    permission !== undefined &&
      PermissionExpiry.isPast({
        expiresAt: permission.expiresAt,
        now: clock.now,
      }),
  );
  let closing = $derived.by(() => {
    if (card === undefined) return null;
    const agent = QuestionWording.agent(card);
    if (closed !== null) {
      return QuestionClosingWording.of({
        closed: closed.state,
        reason: closed.reason,
        agent,
        permissionAsk: permission !== undefined,
      });
    }
    return expired
      ? QuestionClosingWording.expired({
          agent,
          sendState: draft?.sendState ?? 'idle',
        })
      : null;
  });

  $effect(() => {
    if (permission === undefined) return;
    return clock.start();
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
            clock={clock.now}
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
