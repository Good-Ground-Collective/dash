<script lang="ts">
  import { onMount } from 'svelte';
  import { afterNavigate } from '$app/navigation';
  import { getArtifactSheet } from '#lib/artifacts/artifact-sheet.ts';
  import { ArtifactSheetWording } from '#lib/artifacts/artifact-sheet-wording.ts';
  import ArtifactSheet from '#lib/artifacts-ui/ArtifactSheet.svelte';
  import { QuestionClosingWording } from '#lib/questions/answering/closing/question-closing-wording.ts';
  import type { QuestionClosings } from '#lib/questions/answering/closing/question-closings.ts';
  import type { QuestionDeckSvelte } from '#lib/questions/answering/question-deck.svelte.ts';
  import type { QuestionSender } from '#lib/questions/answering/sending/question-sender.ts';
  import { getQuestionStack } from '#lib/questions/question-stack.ts';
  import { QuestionWording } from '#lib/questions/question-wording.ts';

  /** Draws the artifact sheet over any page while one is requested, for the question the request names. The Questions stack steps aside while the sheet is open and comes back on Back. The sheet closes by itself once its question leaves the stack, as it does after an answer is sent. */
  let {
    deck,
    closings,
    sender,
  }: {
    deck: QuestionDeckSvelte;
    closings: QuestionClosings;
    sender: QuestionSender;
  } = $props();

  const sheet = getArtifactSheet();
  const stack = getQuestionStack();

  let request = $derived(sheet.request);
  let cards = $derived(deck.cards);
  let found = $derived(
    request === null
      ? -1
      : cards.findIndex((card) => card.ask.questionId === request.questionId),
  );
  let card = $derived(found === -1 ? undefined : cards[found]);
  let artifact = $derived(
    card?.ask.artifacts?.find(
      (candidate) => candidate.artifactId === request?.artifactId,
    ),
  );
  let draft = $derived(card === undefined ? undefined : deck.draftOf(card));
  let closed = $derived(
    card === undefined ? null : closings.closing(card.ask.questionId),
  );
  let closing = $derived(
    card === undefined || closed === null
      ? null
      : QuestionClosingWording.of({
          closed: closed.state,
          reason: closed.reason,
          agent: QuestionWording.agent(card),
        }),
  );

  onMount(() => sheet.registerRenderer());

  afterNavigate(() => {
    if (sheet.request !== null) void sheet.close();
  });

  $effect(() => {
    if (request !== null && (card === undefined || artifact === undefined)) {
      void sheet.close();
    }
  });

  async function backToStack(itemId?: string): Promise<void> {
    await sheet.close();
    stack.open(itemId === undefined ? undefined : { itemId });
  }

  function later(): void {
    const next = cards[(found + 1) % cards.length];
    if (cards.length < 2 || next === undefined) void sheet.close();
    else void backToStack(next.item.id);
  }
</script>

{#if request !== null && card !== undefined && draft !== undefined && artifact !== undefined}
  {#key request.questionId}
    <ArtifactSheet
      {card}
      {draft}
      {closing}
      {artifact}
      initialVariantKey={request.variantKey}
      position={found}
      total={cards.length}
      studioHref={ArtifactSheetWording.studioPath(card.ask.questionId)}
      onBack={() => backToStack(card.item.id)}
      onClose={() => sheet.close()}
      onSend={() => sender.send({ question: card, draft })}
      onLater={later}
    />
  {/key}
{/if}
