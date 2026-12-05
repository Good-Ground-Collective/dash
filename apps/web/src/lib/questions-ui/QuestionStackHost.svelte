<script lang="ts">
  import { onMount } from 'svelte';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import { getNeedsYouSelection } from '#lib/needs-you/selection/needs-you-selection-context.ts';
  import type { ShellQuestionStackSvelte } from '#lib/questions/shell-question-stack.svelte.ts';
  import QuestionStackModal from '#lib/questions-ui/QuestionStackModal.svelte';

  let { stack }: { stack: ShellQuestionStackSvelte } = $props();

  const selection = getNeedsYouSelection();

  let cards = $derived(selection.current.answerable);
  let now = $state(new Date());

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
    startItemId={stack.startItemId}
    {now}
    onClose={() => stack.close()}
  />
{/if}
