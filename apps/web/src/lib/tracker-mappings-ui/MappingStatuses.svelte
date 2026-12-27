<script lang="ts">
  import {
    type TrackerValueSource,
    trackerValueSourceSchema,
  } from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';
  import ConfirmDialog from '#lib/dialogs-ui/ConfirmDialog.svelte';
  import ChipRow from '#lib/tracker-mappings-ui/ChipRow.svelte';
  import MappingTable from '#lib/tracker-mappings-ui/MappingTable.svelte';
  import UnmappedValues from '#lib/tracker-mappings-ui/UnmappedValues.svelte';
  import type { MappingFlowSvelte } from '#lib/tracker-mappings/mapping-flow.svelte.ts';
  import type { StageRow } from '#lib/tracker-mappings/mapping-view.ts';
  import { SourceLabels } from '#lib/tracker-mappings/source-labels.ts';

  let { flow, disabled }: { flow: MappingFlowSvelte; disabled: boolean } =
    $props();

  const isGithub = $derived(flow.mapping.provider === 'github');

  let confirming = $state(false);
  let pending = $state<{ row: StageRow; source: TrackerValueSource } | null>(
    null,
  );

  const chooseSource = (row: StageRow, select: HTMLSelectElement) => {
    const source = trackerValueSourceSchema.parse(select.value);
    select.value = row.source;
    if (row.values.length === 0) {
      void flow.changeSource(row.stage, source);
      return;
    }
    pending = { row, source };
    confirming = true;
  };
</script>

<section data-part="statuses" aria-label="Statuses">
  <UnmappedValues values={flow.unmapped.map(({ value }) => value)} />

  <MappingTable
    columns={isGithub
      ? ['Dash stage', 'Source', 'GitHub values']
      : ['Dash stage', 'Jira statuses']}
  >
    {#each flow.rows as row (row.stage)}
      {#snippet sourceSelect()}
        <select
          data-part="statuses-source"
          aria-label="{row.label} source"
          value={row.source}
          {disabled}
          onchange={(event) => {
            chooseSource(row, event.currentTarget);
          }}
        >
          {#each SourceLabels.GITHUB as source (source)}
            <option value={source}>{SourceLabels.of(source)}</option>
          {/each}
        </select>
      {/snippet}
      <ChipRow
        label={row.label}
        values={row.values}
        offered={row.offered}
        {disabled}
        source={isGithub ? sourceSelect : undefined}
        onplace={(value) => void flow.place(row.stage, value)}
        onremove={(value) => void flow.remove(row.stage, value)}
      />
    {/each}
  </MappingTable>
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

  [data-part='statuses-source'] {
    min-height: var(--touch-target);
    padding: 0 var(--space-2);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--font-size-sm);
  }

  @media (width < 45rem) {
    [data-part='statuses-source'] {
      width: 100%;
    }
  }
</style>
