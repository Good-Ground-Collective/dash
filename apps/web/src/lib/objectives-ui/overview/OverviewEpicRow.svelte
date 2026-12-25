<script lang="ts">
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';
  import type { OverviewEpicRow } from '#lib/objectives/overview/objective-overview-types.ts';
  import ObjectiveStageBar from '#lib/objectives-ui/ObjectiveStageBar.svelte';
  import OverviewTickets from '#lib/objectives-ui/overview/OverviewTickets.svelte';
  import SolidIcon from '#lib/objectives-ui/SolidIcon.svelte';

  let { epic }: { epic: OverviewEpicRow } = $props();
</script>

<details data-epic={epic.id}>
  <summary>
    <span class="chevron"><SolidIcon name="disclosure" /></span>
    <span class="title">{epic.title}</span>
    <span class="state">
      <AgentTonePill label={epic.stateLabel} tone={epic.tone} />
    </span>
    <span class="meter">
      <span class="ref">{epic.ref}</span>
      <ObjectiveStageBar segments={epic.progress?.segments ?? []} />
      <span class="count">{epic.count}</span>
    </span>
  </summary>
  <div class="body">
    <OverviewTickets list={epic} />
  </div>
</details>

<style>
  summary {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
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

  .chevron {
    display: inline-flex;
    color: var(--ink-muted);
  }

  details[open] .chevron {
    transform: rotate(90deg);
  }

  .title {
    overflow-wrap: anywhere;
    font-weight: var(--font-weight-medium);
  }

  .state {
    justify-self: end;
  }

  .meter {
    --bar-height: 0.5rem;

    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: var(--ref-width) minmax(0, 1fr) var(--count-width);
    align-items: center;
    gap: var(--space-2);
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
  }

  .ref,
  .count {
    color: var(--ink-muted);
    white-space: nowrap;
  }

  .count {
    padding-right: var(--space-1);
    text-align: right;
  }

  .body {
    padding: 0 var(--space-4) var(--space-2);
  }
</style>
