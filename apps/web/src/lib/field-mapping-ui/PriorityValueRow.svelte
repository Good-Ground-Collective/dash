<script lang="ts">
  import {
    priorityChoiceSchema,
    type FieldMappingScope,
    type PriorityValue,
  } from '#lib/api/field-mapping/field-mapping-contracts.ts';
  import type {
    FieldMappingFlow,
    FieldMappingOutcome,
  } from '#lib/field-mapping/field-mapping-flow.ts';
  import { FieldMappingWording } from '#lib/field-mapping/field-mapping-wording.ts';
  import MappingRow from '#lib/field-mapping-ui/MappingRow.svelte';

  let {
    id,
    scope,
    fieldId,
    priority,
    flow,
    busy,
    save,
  }: {
    id: string;
    scope: FieldMappingScope;
    fieldId: string;
    priority: PriorityValue;
    flow: FieldMappingFlow;
    busy: boolean;
    /** Runs one change, answering why it couldn't be saved or null. */
    save: (
      work: () => Promise<FieldMappingOutcome>,
      scope: string,
    ) => Promise<string | null>;
  } = $props();

  const target = $derived({
    connectionId: scope.connectionId,
    scopeNodeId: scope.scopeNodeId,
    fieldId,
    rawValue: priority.rawValue,
  });
</script>

<MappingRow
  {id}
  label={priority.rawValue}
  detail="Default: {FieldMappingWording.priority(
    priority.defaultPriority ?? 'none',
  )}"
  value={priority.overridePriority ?? priority.defaultPriority ?? 'none'}
  options={FieldMappingWording.PRIORITIES.map((choice) => ({
    value: choice,
    label: FieldMappingWording.priority(choice),
  }))}
  disabled={busy}
  changed={priority.overridePriority !== null}
  onchoose={async (picked) => {
    const override = {
      ...target,
      priority: priorityChoiceSchema.parse(picked),
    };
    return save(async () => flow.setValue(override), scope.scopeNodeId);
  }}
  onreset={async () =>
    save(
      async () => flow.reset({ ...target, setting: 'value' }),
      scope.scopeNodeId,
    )}
/>
