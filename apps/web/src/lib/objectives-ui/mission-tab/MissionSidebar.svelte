<script lang="ts">
  import type { MissionChatFacts } from '#lib/objectives/mission/chat/mission-chat-facts.ts';
  import type { MissionWave } from '#lib/objectives/mission/mission-rows.ts';
  import type { ObjectiveDetailProgress } from '#lib/objectives/objective-detail.ts';
  import MissionRunFacts from '#lib/objectives-ui/mission-tab/MissionRunFacts.svelte';
  import MissionWaves from '#lib/objectives-ui/MissionWaves.svelte';
  import ObjectiveProgressBar from '#lib/objectives-ui/ObjectiveProgressBar.svelte';
  import OverviewPanel from '#lib/objectives-ui/overview/OverviewPanel.svelte';

  /** Where the mission stands: progress, the decisions' place, waves and the run's facts. */
  let {
    progress,
    waves,
    facts,
  }: {
    progress: ObjectiveDetailProgress | null;
    waves: MissionWave[];
    /** `null` for a mission with no chat. */
    facts: MissionChatFacts | null;
  } = $props();
</script>

<OverviewPanel>
  <ObjectiveProgressBar {progress} />
</OverviewPanel>
<div class="decisions" data-slot="decisions"></div>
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
  .decisions:empty {
    display: none;
  }

  .waves {
    min-width: 0;
    padding: var(--space-3);
  }
</style>
