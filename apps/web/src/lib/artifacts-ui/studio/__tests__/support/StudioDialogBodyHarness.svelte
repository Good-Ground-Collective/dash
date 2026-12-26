<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { untrack } from 'svelte';
  import { setLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { HandStream } from '#lib/artifacts/studio/__tests__/support/hand-stream.ts';
  import type { StudioDialogRequest } from '#lib/artifacts/studio/dialog/studio-dialog.ts';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import { setQuestionClosings } from '#lib/questions/answering/closing/question-closings-context.ts';
  import type { QuestionClosings } from '#lib/questions/answering/closing/question-closings.ts';
  import { setQuestionDeck } from '#lib/questions/answering/question-deck-context.ts';
  import { QuestionDeckSvelte } from '#lib/questions/answering/question-deck.svelte.ts';
  import { setQuestionSender } from '#lib/questions/answering/sending/question-sender-context.ts';
  import { setThemeContext } from '#lib/theme/theme-context.ts';
  import StudioDialogBody from '#lib/artifacts-ui/studio/StudioDialogBody.svelte';

  /**
   * The dialog's body inside the contexts the root layout and the dialog give it.
   */
  let {
    request,
    cards,
    closings,
  }: {
    request: StudioDialogRequest;
    cards: readonly OpenQuestion[];
    closings: QuestionClosings;
  } = $props();

  untrack(() => {
    const deck = new QuestionDeckSvelte({ closings });
    deck.observe(cards);
    setQuestionClosings(closings);
    setQuestionDeck(deck);
    setQuestionSender({ send: async () => {} });
    setLiveEventStream(new HandStream());
    setThemeContext({
      current: { theme: 'characters', mode: 'light' },
      preview: () => {},
      settle: () => {},
    });
  });
</script>

<Dialog.Root open={true}>
  <StudioDialogBody {request} onclose={() => {}} />
</Dialog.Root>
