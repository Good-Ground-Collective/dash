<script lang="ts">
  import type { ChosenField } from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';
  import ConfirmDialog from '#lib/dialogs-ui/ConfirmDialog.svelte';
  import ChipRow from '#lib/tracker-mappings-ui/ChipRow.svelte';
  import FieldSelect from '#lib/tracker-mappings-ui/FieldSelect.svelte';
  import MappingTable from '#lib/tracker-mappings-ui/MappingTable.svelte';
  import UnmappedValues from '#lib/tracker-mappings-ui/UnmappedValues.svelte';
  import { FieldChoices } from '#lib/tracker-mappings/field-choices.ts';
  import type { MappingFlowSvelte } from '#lib/tracker-mappings/mapping-flow.svelte.ts';
  import { PriorityView } from '#lib/tracker-mappings/priority-view.ts';

  let { flow, disabled }: { flow: MappingFlowSvelte; disabled: boolean } =
    $props();

  const tracker = $derived(
    flow.mapping.provider === 'github' ? 'GitHub' : 'Jira',
  );

  const readsLabels = $derived(PriorityView.readsLabels(flow.mapping));

  let confirming = $state(false);
  let pending = $state<{ field: ChosenField | null } | null>(null);

  const chooseField = (field: ChosenField | null) => {
    if (flow.priorityRows.every(({ values }) => values.length === 0)) {
      void flow.setPriorityField(field);
      return;
    }
    pending = { field };
    confirming = true;
  };
</script>

<section data-part="priority" aria-label="Priority">
  <FieldSelect
    label="{tracker} field"
    choice={FieldChoices.priority(flow.mapping)}
    error={flow.mapping.fieldsError}
    {disabled}
    onchoose={chooseField}
  />

  <UnmappedValues
    values={PriorityView.unplaced(flow.mapping).map(({ value }) => value)}
  />

  <MappingTable columns={['Dash priority', `${tracker} values`]}>
    {#each flow.priorityRows as row (row.priority)}
      <ChipRow
        label={row.priority}
        values={readsLabels ? [row.priority] : row.values}
        offered={row.offered}
        readOnly={readsLabels}
        {disabled}
        onplace={(value) => void flow.placePriority(row.priority, value)}
        onremove={(value) => void flow.removePriority(row.priority, value)}
      />
    {/each}
  </MappingTable>
</section>

{#if pending !== null}
  <ConfirmDialog
    bind:open={confirming}
    title="Change the {tracker} field?"
    description="The values in P1, P2 and P3 are removed."
    confirmLabel="Change field"
    disabled={flow.saving}
    onConfirm={() => {
      if (pending !== null) {
        void flow.setPriorityField(pending.field);
      }
    }}
  />
{/if}

<style>
  [data-part='priority'] {
    display: grid;
    gap: var(--space-4);
    min-width: 0;
  }
</style>
