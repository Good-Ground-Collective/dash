<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity';
  import { goto } from '$app/navigation';
  import { getArtifactSheet } from '#lib/artifacts/artifact-sheet.ts';
  import { StudioDialogContext } from '#lib/artifacts/studio/dialog/studio-dialog-context.ts';
  import { PageQuestionArtifactOpener } from '#lib/artifacts/studio/dialog/question-artifact-opener.ts';
  import type { MissionDecision } from '#lib/objectives/mission-chat/mission-decisions.ts';
  import { MissionDecisionsAnchor } from '#lib/objectives/mission-chat/mission-decisions-anchor.ts';
  import { MissionDecisionsWording } from '#lib/objectives/mission-chat/mission-decisions-wording.ts';
  import { getQuestionDeck } from '#lib/questions/answering/question-deck-context.ts';
  import { getQuestionStack } from '#lib/questions/question-stack.ts';
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';
  import MissionDecisionRow from '#lib/objectives-ui/MissionDecisionRow.svelte';
  import SolidIcon from '#lib/shell/SolidIcon.svelte';

  /**
   * Every decision waiting on the mission, collapsed to its heading when none wait. Open shows a
   * question's artifact; Answer goes to its card in the chat, or opens the card stack on it where
   * no chat draws one.
   */
  let { decisions }: { decisions: MissionDecision[] } = $props();

  const deck = getQuestionDeck();
  const sheet = getArtifactSheet();
  const stack = getQuestionStack();
  const opener = new PageQuestionArtifactOpener({
    dialog: StudioDialogContext.find(),
    sheet,
    visit: (href) => void goto(href),
  });
  const phone = new MediaQuery('width < 40rem', false);
</script>

<section
  class="panel"
  id={MissionDecisionsAnchor.PANEL_ID}
  aria-labelledby={MissionDecisionsAnchor.HEADING_ID}
  data-part="mission-decisions"
>
  <details open={decisions.length > 0}>
    <summary>
      <span class="marker"><SolidIcon name="disclosure" /></span>
      <h2 id={MissionDecisionsAnchor.HEADING_ID} tabindex="-1">
        {MissionDecisionsWording.HEADING}
      </h2>
      <span data-part="mission-decisions-count">
        <AgentTonePill label={String(decisions.length)} tone="muted" />
      </span>
    </summary>
    {#if decisions.length > 0}
      <ul>
        {#each decisions as decision (decision.questionId)}
          <MissionDecisionRow
            {decision}
            {deck}
            {stack}
            {opener}
            phone={phone.current}
            sheetRendered={sheet.isRendered}
          />
        {/each}
      </ul>
    {/if}
  </details>
</section>

<style>
  .panel {
    min-width: 0;
    scroll-margin-top: calc(var(--shell-sticky-top, 0px) + var(--space-5));
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  summary {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch-target);
    padding: var(--space-3) var(--space-4);
    list-style: none;
    cursor: pointer;
  }

  summary::-webkit-details-marker {
    display: none;
  }

  .marker {
    display: inline-flex;
    color: var(--ink-muted);
  }

  details[open] .marker {
    transform: rotate(90deg);
  }

  details[open] summary {
    border-bottom: var(--border-divider) solid var(--line-divider);
  }

  h2 {
    font-family: var(--font-display);
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
</style>
