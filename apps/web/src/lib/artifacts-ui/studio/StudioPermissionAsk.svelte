<script lang="ts">
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import { QuestionCardClosingSvelte } from '#lib/questions/answering/closing/question-card-closing.svelte.ts';
  import { getQuestionClosings } from '#lib/questions/answering/closing/question-closings-context.ts';
  import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';
  import PermissionAnswerBar from '#lib/questions-ui/PermissionAnswerBar.svelte';
  import PermissionCard from '#lib/questions-ui/PermissionCard.svelte';

  /** A permission ask on its own page for a viewer who may not decide it: the card, and how it ended once it has. */
  let {
    card,
    draft,
    now,
    onLeave,
  }: {
    card: OpenQuestion;
    draft: QuestionDraft;
    now: Date;
    onLeave: () => void;
  } = $props();

  const cardClosing = new QuestionCardClosingSvelte({
    card: () => card,
    draft: () => draft,
    closings: getQuestionClosings(),
  });
  let closing = $derived(cardClosing.closing);

  $effect(() => cardClosing.start());
</script>

<div class="ask" data-part="studio-permission">
  <div class="card">
    <PermissionCard
      question={card}
      {now}
      clock={cardClosing.now}
      struck={closing?.nobodyWaiting ?? false}
    />
  </div>
  <PermissionAnswerBar
    {draft}
    {closing}
    answerable={false}
    onSend={() => undefined}
    onLater={onLeave}
    onMoveOn={onLeave}
    lastCard={true}
  />
</div>

<style>
  .ask {
    display: flex;
    flex-direction: column;
    width: min(42.5rem, 100%);
    margin: 0 auto;
  }

  .card {
    padding: var(--space-5) var(--space-4);
  }
</style>
