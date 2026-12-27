<script lang="ts">
  import FieldSelect from '#lib/tracker-mappings-ui/FieldSelect.svelte';
  import { FieldChoices } from '#lib/tracker-mappings/field-choices.ts';
  import type { MappingFlowSvelte } from '#lib/tracker-mappings/mapping-flow.svelte.ts';

  let { flow, disabled }: { flow: MappingFlowSvelte; disabled: boolean } =
    $props();
</script>

<section data-part="due-date" aria-label="Due date">
  <FieldSelect
    label="{flow.mapping.provider === 'github' ? 'GitHub' : 'Jira'} field"
    choice={FieldChoices.dueDate(flow.mapping)}
    error={flow.mapping.fieldsError}
    {disabled}
    onchoose={(field) => void flow.setDueDateField(field)}
  />
</section>

<style>
  [data-part='due-date'] {
    display: grid;
    gap: var(--space-4);
    min-width: 0;
  }
</style>
