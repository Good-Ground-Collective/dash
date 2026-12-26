<script lang="ts">
  import { onMount } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import { goto } from '$app/navigation';
  import { getArtifactSheet } from '#lib/artifacts/artifact-sheet.ts';
  import {
    ArtifactVariantChoices,
    type ArtifactVariantRef,
  } from '#lib/artifacts/artifact-variant-choices.ts';
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
  import { StudioDialogContext } from '#lib/artifacts/studio/dialog/studio-dialog-context.ts';
  import { StudioRoutes } from '#lib/artifacts/studio/studio-routes.ts';
  import ArtifactThumbnails from '#lib/artifacts-ui/ArtifactThumbnails.svelte';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';
  import { getQuestionSender } from '#lib/questions/answering/sending/question-sender-context.ts';
  import { QuestionWording } from '#lib/questions/question-wording.ts';
  import PermissionAnswerBar from '#lib/questions-ui/PermissionAnswerBar.svelte';
  import PermissionCard from '#lib/questions-ui/PermissionCard.svelte';
  import QuestionAnswerBar from '#lib/questions-ui/QuestionAnswerBar.svelte';
  import QuestionCard from '#lib/questions-ui/QuestionCard.svelte';

  /**
   * A question of the chat still to be answered: its options, free text and attached artifacts,
   * sent through the shell's one sender. Open goes to Studio on a desktop screen, in a dialog where
   * the page offers one, and to the sheet on a phone.
   */
  let {
    card,
    draft,
    keys,
    clock,
  }: {
    card: OpenQuestion;
    draft: QuestionDraft;
    keys: boolean;
    /**
     * The time a permission ask counts down against.
     */
    clock: Date;
  } = $props();

  const sender = getQuestionSender();
  const sheet = getArtifactSheet();
  const dialog = StudioDialogContext.find();
  const phone = new MediaQuery('width < 40rem', false);
  let now = $state(new Date());

  let artifacts = $derived(card.ask.artifacts ?? []);
  let canOpen = $derived(
    StudioRoutes.opensStudio({ phone: phone.current }) || sheet.isRendered,
  );

  onMount(() =>
    new ClockRefresh({
      refresh: () => {
        now = new Date();
      },
    }).start(),
  );

  function openArtifact(
    variant: ArtifactVariantRef | null,
    trigger: HTMLElement,
  ): void {
    if (variant === null) return;
    const { questionId } = card.ask;
    if (StudioRoutes.opensStudio({ phone: phone.current })) {
      if (dialog?.open({ questionId, ...variant }, trigger) === true) return;
      void goto(
        StudioRoutes.href({ questionId, artifactId: variant.artifactId }),
      );
      return;
    }
    sheet.open({ questionId, ...variant }, trigger);
  }

  function openBestArtifact(trigger: HTMLElement): void {
    openArtifact(
      ArtifactVariantChoices.requested({
        ask: card.ask,
        picked: (block) => draft.picked(block),
        phone: phone.current,
      }),
      trigger,
    );
  }

  function send(): void {
    void sender.send({ question: card, draft });
  }
</script>

{#snippet thumbnails(attached: { locked: boolean })}
  <ArtifactThumbnails
    ask={card.ask}
    {draft}
    locked={attached.locked}
    phone={phone.current}
    onopen={canOpen ? openArtifact : null}
  />
{/snippet}

{#if card.ask.permission !== undefined}
  <PermissionCard question={card} {now} {clock} struck={false} />
  {#if card.ask.mayAnswer}
    <PermissionAnswerBar
      {draft}
      closing={null}
      onSend={send}
      onLater={null}
      onMoveOn={null}
    />
  {/if}
{:else}
  <QuestionCard
    question={card}
    {now}
    {draft}
    {keys}
    attachment={artifacts.length === 0 ? undefined : thumbnails}
  />
  <QuestionAnswerBar
    agent={QuestionWording.agent(card)}
    {draft}
    closing={null}
    onSend={send}
    onLater={null}
    onOpen={canOpen &&
    ArtifactsWording.opensInSheet({ artifacts, phone: phone.current })
      ? openBestArtifact
      : null}
  />
{/if}
