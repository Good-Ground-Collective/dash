<script lang="ts">
  import type { ObjectiveAttentionReport } from '#lib/api/objective-attention/objective-attention-contracts.ts';
  import type { ObjectiveMissionReport } from '#lib/api/objective-missions/objective-mission-contracts.ts';
  import type {
    EpicObjective,
    InitiativeObjective,
  } from '#lib/api/objectives-contracts.ts';
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';
  import type { ObjectiveDetail } from '#lib/objectives/objective-detail.ts';
  import { ObjectiveOverview } from '#lib/objectives/overview/objective-overview.ts';
  import ObjectiveProgressBar from '#lib/objectives-ui/ObjectiveProgressBar.svelte';
  import OverviewAttention from '#lib/objectives-ui/overview/OverviewAttention.svelte';
  import OverviewEpicRow from '#lib/objectives-ui/overview/OverviewEpicRow.svelte';
  import OverviewNotices from '#lib/objectives-ui/overview/OverviewNotices.svelte';
  import OverviewPanel from '#lib/objectives-ui/overview/OverviewPanel.svelte';
  import OverviewTickets from '#lib/objectives-ui/overview/OverviewTickets.svelte';
  import OverviewWaiting from '#lib/objectives-ui/overview/OverviewWaiting.svelte';

  let {
    detail,
    objective,
    mission,
    attention,
    truncated,
  }: {
    detail: ObjectiveDetail;
    objective: InitiativeObjective | EpicObjective;
    mission: ObjectiveMissionReport | null;
    attention: ObjectiveAttentionReport | null;
    truncated: boolean;
  } = $props();

  let overview = $derived(
    new ObjectiveOverview({ objective, mission, attention, truncated }),
  );
  let refWidth = $derived(widest((overview.epics ?? []).map(({ ref }) => ref)));
  let countWidth = $derived(
    widest((overview.epics ?? []).map(({ count }) => count)),
  );

  let listed = $derived(overview.attention.length > 0);
  let sideShown = $derived(detail.waiting.length > 0 || listed);
  /** The notices sit under Needs attention when it lists anything, else over the tickets. */
  let ticketNotices = $derived(listed ? [] : overview.incomplete);

  /** The width of the longest text in the row's monospace face, so every row's bar lines up. */
  function widest(texts: string[]): string {
    return `${String(Math.max(4, ...texts.map(({ length }) => length)))}ch`;
  }
</script>

<div class="overview">
  <OverviewPanel>
    <ObjectiveProgressBar progress={detail.progress}>
      {#snippet aside()}
        {#if overview.current !== null}
          <span class="current" data-part="overview-current">
            <AgentTonePill label={overview.current} tone="warn" />
          </span>
        {/if}
      {/snippet}
    </ObjectiveProgressBar>
  </OverviewPanel>
  <div class="columns" class:split={sideShown}>
    <div class="side" class:bare={!sideShown}>
      {#if detail.waiting.length > 0}
        <OverviewWaiting waiting={detail.waiting} />
      {/if}
      <div data-slot="attention">
        {#if listed}
          <OverviewAttention
            rows={overview.attention}
            notices={overview.incomplete}
          />
        {/if}
      </div>
    </div>
    <div class="main">
      {#if overview.epics !== null}
        <OverviewPanel heading={{ id: 'overview-epics', title: 'Epics' }}>
          <OverviewNotices notices={ticketNotices} />
          <ul
            style:--ref-width={refWidth}
            style:--count-width={`calc(${countWidth} + var(--space-1))`}
          >
            {#each overview.epics as epic (epic.id)}
              <li><OverviewEpicRow {epic} /></li>
            {:else}
              <li class="empty">No epics yet.</li>
            {/each}
          </ul>
        </OverviewPanel>
      {/if}
      {#if overview.tickets !== null}
        <OverviewPanel heading={{ id: 'overview-tickets', title: 'Tickets' }}>
          <OverviewNotices notices={ticketNotices} />
          <div class="tickets">
            <OverviewTickets list={overview.tickets} />
          </div>
        </OverviewPanel>
      {/if}
    </div>
  </div>
</div>

<style>
  .overview,
  .columns,
  .side,
  .main {
    display: grid;
    align-content: start;
    gap: var(--space-4);
    min-width: 0;
  }

  .current {
    min-width: 0;
  }

  .current :global(.pill) {
    overflow-wrap: anywhere;
    white-space: normal;
  }

  .bare,
  .side > :empty {
    display: none;
  }

  @media (width >= 40rem) {
    .columns.split {
      grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
      grid-template-areas: 'main side';
    }

    .split > .main {
      grid-area: main;
    }

    .split > .side {
      grid-area: side;
    }
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li + li {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .tickets {
    padding: var(--space-2) var(--space-4);
  }

  .empty {
    padding: var(--space-3) var(--space-4);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }
</style>
