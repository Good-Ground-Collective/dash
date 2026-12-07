<script lang="ts">
  import { onMount } from 'svelte';
  import { getArtifactSheet } from '#lib/artifacts/artifact-sheet.ts';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import { getNeedsYouFeed } from '#lib/needs-you/needs-you-feed-context.ts';
  import { getNeedsYouSelection } from '#lib/needs-you/selection/needs-you-selection-context.ts';
  import { BrowserSendHaptic } from '#lib/questions/answering/sending/browser-send-haptic.ts';
  import { FeedQuestionSender } from '#lib/questions/answering/sending/feed-question-sender.ts';
  import { getQuestionClosings } from '#lib/questions/answering/closing/question-closings-context.ts';
  import { QuestionDeckSvelte } from '#lib/questions/answering/question-deck.svelte.ts';
  import type { ShellQuestionStackSvelte } from '#lib/questions/shell-question-stack.svelte.ts';
  import QuestionStackModal from '#lib/questions-ui/QuestionStackModal.svelte';

  let { stack }: { stack: ShellQuestionStackSvelte } = $props();

  const selection = getNeedsYouSelection();
  const sheet = getArtifactSheet();
  const closings = getQuestionClosings();
  const deck = new QuestionDeckSvelte({ closings });
  const sender = new FeedQuestionSender({
    feed: getNeedsYouFeed(),
    closings,
    haptic: new BrowserSendHaptic(),
  });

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
