<script lang="ts">
  import ArtifactThumbnails from '#lib/artifacts-ui/ArtifactThumbnails.svelte';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';
  import QuestionAnswerBar from '#lib/questions-ui/QuestionAnswerBar.svelte';
  import QuestionCard from '#lib/questions-ui/QuestionCard.svelte';

  let {
    question,
    draft,
    phone = false,
    canOpen = false,
  }: {
    question: OpenQuestion;
    draft: QuestionDraft;
    phone?: boolean;
    canOpen?: boolean;
  } = $props();
</script>

{#snippet artifacts(attached: { locked: boolean })}
  <ArtifactThumbnails
    ask={question.ask}
    {draft}
    locked={attached.locked}
    {phone}
    onopen={canOpen ? () => {} : null}
  />
{/snippet}

<QuestionCard
  {question}
  now={new Date('2026-12-04T12:00:00.000Z')}
  {draft}
  attachment={artifacts}
/>
<QuestionAnswerBar
  agent="otter"
  {draft}
  closing={null}
  onSend={() => {}}
  onLater={() => {}}
  onOpen={canOpen ? () => {} : null}
/>
