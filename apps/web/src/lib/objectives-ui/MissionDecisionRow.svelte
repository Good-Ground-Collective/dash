<script lang="ts">
  import { ArtifactVariantChoices } from '#lib/artifacts/artifact-variant-choices.ts';
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
  import type { QuestionArtifactOpener } from '#lib/artifacts/studio/dialog/question-artifact-opener.ts';
  import { StudioRoutes } from '#lib/artifacts/studio/studio-routes.ts';
  import type { MissionDecision } from '#lib/objectives/mission-chat/mission-decisions.ts';
  import { MissionDecisionsWording } from '#lib/objectives/mission-chat/mission-decisions-wording.ts';
  import type { QuestionDeckSvelte } from '#lib/questions/answering/question-deck.svelte.ts';
  import type { QuestionStack } from '#lib/questions/question-stack.ts';
  import { ChatDecisionAnchor } from '#lib/tasks/chat/decisions/chat-decision-anchor.ts';
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';
  import QuestionText from '#lib/questions-ui/QuestionText.svelte';

  /** One waiting decision: what was asked, then its header and the button that gets to it. */
  let {
    decision,
    deck,
    stack,
    opener,
    phone,
    sheetRendered,
  }: {
    decision: MissionDecision;
    deck: Pick<QuestionDeckSvelte, 'draftOf'>;
    stack: Pick<QuestionStack, 'open'>;
    opener: QuestionArtifactOpener;
    phone: boolean;
    /** Whether something draws the sheet, which a phone's Open needs. */
    sheetRendered: boolean;
  } = $props();

  const uid = $props.id();
  const textId = `${uid}-text`;

  let artifacts = $derived(decision.card?.ask.artifacts ?? []);
  let opens = $derived(
    decision.card?.ask.mayAnswer === true &&
      artifacts.some(({ variants }) => variants.length > 0) &&
      ArtifactsWording.opensInSheet({ artifacts, phone }) &&
      (StudioRoutes.opensStudio({ phone }) || sheetRendered),
  );

  function openArtifact(event: MouseEvent): void {
    const { card } = decision;
    if (card === null) return;
    const variant = ArtifactVariantChoices.requested({
      ask: card.ask,
      picked: (block) => deck.draftOf(card).picked(block),
      phone,
    });
    if (variant === null) return;
    opener.open({
      request: { questionId: decision.questionId, ...variant },
      trigger: event.currentTarget as HTMLElement,
      phone,
    });
  }

  function answer(): void {
    const { questionId } = decision;
    if (ChatDecisionAnchor.reveal({ page: document, questionId })) return;
    stack.open({ questionId });
  }
</script>

<li data-part="mission-decision" data-question={decision.questionId}>
  {#if decision.text !== null}
    <div id={textId}><QuestionText source={decision.text} compact /></div>
  {/if}
  <div class="meta" data-part="mission-decision-meta">
    <span class="header">
      <AgentTonePill label={decision.header} tone="muted" />
    </span>
    <button
      type="button"
      aria-describedby={decision.text === null ? undefined : textId}
      onclick={opens ? openArtifact : answer}
    >
      {opens ? MissionDecisionsWording.OPEN : MissionDecisionsWording.ANSWER}
    </button>
  </div>
</li>

<style>
  li {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
    padding: var(--space-3) var(--space-4);
  }

  li + :global(li) {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .meta {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
  }

  .header {
    min-width: 0;
    overflow: hidden;
  }

  button {
    flex: none;
    min-width: var(--touch-target);
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--ink);
    border-radius: var(--radius-control);
    background: var(--ink);
    color: var(--surface);
    font-weight: var(--font-weight-semibold);
    cursor: pointer;
  }
</style>
