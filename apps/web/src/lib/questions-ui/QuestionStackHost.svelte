<script lang="ts">
  import { onMount } from 'svelte';
  import { getArtifactSheet } from '#lib/artifacts/artifact-sheet.ts';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import { getNeedsYouSelection } from '#lib/needs-you/selection/needs-you-selection-context.ts';
  import type { QuestionClosings } from '#lib/questions/answering/closing/question-closings.ts';
  import type { QuestionDeckSvelte } from '#lib/questions/answering/question-deck.svelte.ts';
  import type { QuestionSender } from '#lib/questions/answering/sending/question-sender.ts';
  import type { ShellQuestionStackSvelte } from '#lib/questions/shell-question-stack.svelte.ts';
  import QuestionStackModal from '#lib/questions-ui/QuestionStackModal.svelte';

  /** Shows the question stack over any page while it is open. The deck and the sender are the shell's, so the artifact sheet answers from the same drafts. */
  let {
    stack,
    deck,
    closings,
    sender,
  }: {
    stack: ShellQuestionStackSvelte;
    deck: QuestionDeckSvelte;
    closings: QuestionClosings;
    sender: QuestionSender;
  } = $props();

  const selection = getNeedsYouSelection();
  const sheet = getArtifactSheet();

  let cards = $derived(deck.cards);
  let now = $state(new Date());

  $effect.pre(() => {
    deck.observe(selection.current.questions);
  });

  $effect(() => {
    if (stack.isOpen && cards.length === 0) stack.close();
  });

  onMount(() =>
    new ClockRefresh({
      refresh: () => {
        now = new Date();
      },
    }).start(),
  );
</script>

{#if stack.isOpen && cards.length > 0}
  <QuestionStackModal
    {cards}
    {deck}
    {closings}
    {sender}
    {sheet}
    opener={stack.opener}
    startItemId={stack.startItemId}
    {now}
    onClose={() => stack.close()}
  />
{/if}
