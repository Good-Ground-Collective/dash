<script lang="ts">
  import type { MissionChatFacts } from '#lib/objectives/mission/chat/mission-chat-facts.ts';
  import type { MissionDecision } from '#lib/objectives/mission-chat/mission-decisions.ts';
  import type { MissionWave } from '#lib/objectives/mission/mission-rows.ts';
  import type { ObjectiveDetailProgress } from '#lib/objectives/objective-detail.ts';
  import MissionDecisionsPanel from '#lib/objectives-ui/MissionDecisionsPanel.svelte';
  import MissionRunFacts from '#lib/objectives-ui/mission-tab/MissionRunFacts.svelte';
  import MissionWaves from '#lib/objectives-ui/MissionWaves.svelte';
  import ObjectiveProgressBar from '#lib/objectives-ui/ObjectiveProgressBar.svelte';
  import OverviewPanel from '#lib/objectives-ui/overview/OverviewPanel.svelte';

  /** Where the mission stands: progress, the waiting decisions, waves and the run's facts. */
  let {
    progress,
    decisions,
    waves,
    facts,
  }: {
    progress: ObjectiveDetailProgress | null;
    decisions: MissionDecision[];
    waves: MissionWave[];
    /** `null` for a mission with no chat. */
    facts: MissionChatFacts | null;
  } = $props();
</script>

<OverviewPanel>
  <ObjectiveProgressBar {progress} />
</OverviewPanel>
<MissionDecisionsPanel {decisions} />
{#if waves.length > 0}
  <OverviewPanel heading={{ id: 'mission-waves', title: 'Waves' }}>
    <div class="waves"><MissionWaves {waves} /></div>
  </OverviewPanel>
{/if}
{#if facts !== null}
  <OverviewPanel heading={{ id: 'mission-facts', title: 'This mission' }}>
    <MissionRunFacts {facts} />
  </OverviewPanel>
{/if}

<style>
  .waves {
    min-width: 0;
    padding: var(--space-3);
  }
</style>
