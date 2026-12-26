<script lang="ts">
  import { untrack } from 'svelte';
  import { setArtifactSheet } from '#lib/artifacts/artifact-sheet.ts';
  import { ShellArtifactSheetSvelte } from '#lib/artifacts/shell-artifact-sheet.svelte.ts';
  import type { ChatQuestion } from '#lib/api/tasks/task-chat-contracts.ts';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import { setQuestionClosings } from '#lib/questions/answering/closing/question-closings-context.ts';
  import type { QuestionClosings } from '#lib/questions/answering/closing/question-closings.ts';
  import { setQuestionDeck } from '#lib/questions/answering/question-deck-context.ts';
  import { QuestionDeckSvelte } from '#lib/questions/answering/question-deck.svelte.ts';
  import { setQuestionSender } from '#lib/questions/answering/sending/question-sender-context.ts';
  import ChatDecisionCard from '#lib/tasks-ui/chat-decisions/ChatDecisionCard.svelte';

  /**
   * A decision card inside the contexts the root layout gives it.
   */
  let {
    question,
    cards = [],
    closings,
  }: {
    question: ChatQuestion;
    cards?: readonly OpenQuestion[];
    closings: QuestionClosings;
  } = $props();

  untrack(() => {
    const deck = new QuestionDeckSvelte({ closings });
    deck.observe(cards);
    setQuestionClosings(closings);
    setQuestionDeck(deck);
    setQuestionSender({ send: async () => {} });
    setArtifactSheet(new ShellArtifactSheetSvelte());
  });
</script>

<ChatDecisionCard {question} keys={false} />
