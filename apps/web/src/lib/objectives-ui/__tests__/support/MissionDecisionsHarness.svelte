<script lang="ts">
  import { untrack } from 'svelte';
  import { setArtifactSheet } from '#lib/artifacts/artifact-sheet.ts';
  import { ShellArtifactSheetSvelte } from '#lib/artifacts/shell-artifact-sheet.svelte.ts';
  import type { MissionDecision } from '#lib/objectives/mission-chat/mission-decisions.ts';
  import { setQuestionDeck } from '#lib/questions/answering/question-deck-context.ts';
  import { QuestionDeckSvelte } from '#lib/questions/answering/question-deck.svelte.ts';
  import { setQuestionStack } from '#lib/questions/question-stack.ts';
  import MissionDecisionsPanel from '#lib/objectives-ui/MissionDecisionsPanel.svelte';

  /** The Decisions panel inside the contexts the root layout gives it. */
  let { decisions }: { decisions: MissionDecision[] } = $props();

  untrack(() => {
    setQuestionDeck(
      new QuestionDeckSvelte({
        closings: {
          closing: () => null,
          markSent: () => {},
          sentFromHere: () => false,
          unmarkSent: () => {},
          recordClosed: () => {},
          start: () => () => {},
        },
      }),
    );
    setQuestionStack({ opener: null, open: () => {}, close: () => {} });
    setArtifactSheet(new ShellArtifactSheetSvelte());
  });
</script>

<MissionDecisionsPanel {decisions} />
