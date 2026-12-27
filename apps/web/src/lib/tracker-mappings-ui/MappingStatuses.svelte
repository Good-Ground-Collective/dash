<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { onMount, untrack } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import type {
    TrackerMapping,
    TrackerValueSource,
  } from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';
  import { HttpTrackerMappings } from '#lib/api/tracker-mappings/tracker-mappings.ts';
  import ConfirmDialog from '#lib/dialogs-ui/ConfirmDialog.svelte';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { LiveFeedRefresh } from '#lib/live/live-feed-refresh.ts';
  import Chip from '#lib/objectives-ui/Chip.svelte';
  import { ObjectivesLiveEvents } from '#lib/objectives/objectives-live-events.ts';
  import MappingTabs from '#lib/tracker-mappings-ui/MappingTabs.svelte';
  import StatusRow from '#lib/tracker-mappings-ui/StatusRow.svelte';
  import { MappingFlowSvelte } from '#lib/tracker-mappings/mapping-flow.svelte.ts';
  import type { StageRow } from '#lib/tracker-mappings/mapping-view.ts';
  import { SourceLabels } from '#lib/tracker-mappings/source-labels.ts';

  /** The mapping as the page was served. Later reads and changes are the flow’s. */
  let { initial }: { initial: TrackerMapping } = $props();

  const flow = new MappingFlowSvelte({
    client: HttpTrackerMappings.inBrowser({ baseUrl: API_BASE_URL }),
    mapping: untrack(() => initial),
  });
  const liveEvents = getLiveEventStream();
  const isGithub = $derived(flow.mapping.provider === 'github');

  let mounted = $state(false);
  let confirming = $state(false);
  let pending = $state<{ row: StageRow; source: TrackerValueSource } | null>(
    null,
  );

  const chooseSource = (row: StageRow, source: TrackerValueSource) => {
    if (row.values.length === 0) {
      void flow.changeSource(row.stage, source);
      return;
    }
    pending = { row, source };
    confirming = true;
  };

  onMount(() => {
    mounted = true;
  });

  $effect(() =>
    new LiveFeedRefresh({
      stream: liveEvents,
      definitions: [ObjectivesLiveEvents.SYNCED],
      refresh: async () => flow.refresh(),
    }).start(),
  );
</script>

<MappingTabs unmappedCount={flow.unmapped.length} />

<section data-part="statuses" aria-label="Statuses">
  {#if flow.unmapped.length > 0}
    <div data-part="statuses-unmapped">
      <Chip tone="warn">{flow.unmapped.length} unmapped</Chip>
      <span data-part="statuses-unmapped-values">
        {flow.unmapped.map(({ value }) => value).join(', ')}
      </span>
    </div>
  {/if}

  <table data-part="statuses-table">
    <thead data-part="statuses-head">
      <tr>
        <th scope="col" data-part="statuses-column">Dash stage</th>
        {#if isGithub}
          <th scope="col" data-part="statuses-column">Source</th>
        {/if}
        <th scope="col" data-part="statuses-column">
          {isGithub ? 'GitHub values' : 'Jira statuses'}
        </th>
      </tr>
    </thead>
    <tbody data-part="statuses-body">
      {#each flow.rows as row (row.stage)}
        <StatusRow
          {row}
          withSource={isGithub}
          disabled={!mounted || flow.saving}
          onplace={(value) => void flow.place(row.stage, value)}
          onremove={(value) => void flow.remove(row.stage, value)}
          onsource={(source) => {
            chooseSource(row, source);
          }}
        />
      {/each}
    </tbody>
  </table>

  <div role="alert" data-part="statuses-problem">
    {#if flow.problem !== null}
      <p class="auth-error">{flow.problem}</p>
    {/if}
  </div>
</section>

{#if pending !== null}
  <ConfirmDialog
    bind:open={confirming}
    title="Read {pending.row.label} from {SourceLabels.of(pending.source)}?"
    description="The values in this row are removed."
    confirmLabel="Change source"
    disabled={flow.saving}
    onConfirm={() => {
      if (pending !== null) {
        void flow.changeSource(pending.row.stage, pending.source);
      }
    }}
  />
{/if}

<style>
  [data-part='statuses'] {
    display: grid;
    gap: var(--space-4);
    min-width: 0;
  }

  [data-part='statuses-unmapped'] {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
  }

  [data-part='statuses-unmapped-values'] {
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  [data-part='statuses-table'] {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
  }

  [data-part='statuses-column'] {
    padding: var(--space-2) var(--space-3);
    text-align: left;
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  [data-part='statuses-problem']:empty {
    display: none;
  }

  @media (width < 45rem) {
    [data-part='statuses-head'] {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }

    [data-part='statuses-table'],
    [data-part='statuses-body'] {
      display: grid;
      gap: var(--space-2);
    }

    [data-part='statuses-table'] {
      background: none;
      border: 0;
    }
  }
</style>
