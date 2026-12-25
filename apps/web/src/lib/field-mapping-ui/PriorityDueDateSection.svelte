<script lang="ts">
  import type {
    FieldMapping,
    FieldMappingKind,
    MappableField,
    MappedField,
  } from '#lib/api/field-mapping/field-mapping-contracts.ts';
  import type {
    FieldMappingFlow,
    FieldMappingOutcome,
  } from '#lib/field-mapping/field-mapping-flow.ts';
  import { FieldMappingWording } from '#lib/field-mapping/field-mapping-wording.ts';
  import { MappableFieldOptions } from '#lib/field-mapping/mappable-field-options.ts';
  import SolidIcon from '#lib/objectives-ui/SolidIcon.svelte';
  import MappingRow from '#lib/field-mapping-ui/MappingRow.svelte';
  import PriorityValueRow from '#lib/field-mapping-ui/PriorityValueRow.svelte';

  let {
    mapping,
    id,
    flow,
    busy,
    save,
  }: {
    mapping: FieldMapping;
    /** Unique on the page, and the stem of the ids inside the section. */
    id: string;
    flow: FieldMappingFlow;
    busy: boolean;
    /** Runs one change, answering why it couldn't be saved or null. */
    save: (
      work: () => Promise<FieldMappingOutcome>,
      scope: string,
    ) => Promise<string | null>;
  } = $props();

  let open = $state(false);
  let fields = $state<MappableField[] | null>(null);
  let loading = $state(false);
  let fieldsProblem = $state<string | null>(null);

  const scope = $derived({
    connectionId: mapping.connectionId,
    scopeNodeId: mapping.scopeNodeId,
  });

  async function readFields() {
    if (fields !== null || loading) return;
    loading = true;
    fieldsProblem = null;
    const outcome = await flow.fields(scope);
    if (outcome.kind === 'fields') fields = outcome.fields;
    else fieldsProblem = outcome.message;
    loading = false;
  }

  function optionsFor(
    kind: MappableField['kind'],
    chosen: MappedField | null,
    unset: string,
  ) {
    const offered = MappableFieldOptions.of({
      fields: fields ?? [],
      kind,
      chosen,
    });
    return [
      { value: '', label: unset },
      ...offered.map((field) => ({ value: field.id, label: field.name })),
    ];
  }

  async function reset(kind: FieldMappingKind) {
    return save(
      async () => flow.reset({ ...scope, setting: 'field', kind }),
      mapping.scopeNodeId,
    );
  }

  async function choose(kind: FieldMappingKind, fieldId: string) {
    const field = fields?.find((offered) => offered.id === fieldId);
    if (field === undefined) return reset(kind);
    const choice = {
      ...scope,
      kind,
      field: { id: field.id, name: field.name },
    };
    return save(async () => flow.setChoice(choice), mapping.scopeNodeId);
  }
</script>

<section class="tracker" aria-labelledby="{id}-title">
  <details
    bind:open
    ontoggle={(event) => {
      if (event.currentTarget.open) void readFields();
    }}
  >
    <summary>
      <span class="marker"><SolidIcon name="disclosure" /></span>
      <span class="heading">
        <h3 id="{id}-title">{mapping.scopeNodeId}</h3>
        <span class="detail">{FieldMappingWording.source(mapping)}</span>
      </span>
    </summary>
    {#if open}
      <div class="parts">
        <div role="group" aria-labelledby="{id}-priority">
          <h4 id="{id}-priority">Priority</h4>
          <ul class="mapping-rows">
            <MappingRow
              id="{id}-priority-field"
              label="Priority field"
              value={mapping.priorityField?.id ?? ''}
              options={optionsFor('choice', mapping.priorityField, 'Default')}
              disabled={busy}
              selectLocked={fields === null}
              changed={mapping.priorityField !== null}
              loadProblem={fieldsProblem}
              onchoose={async (picked) => choose('priority', picked)}
              onreset={async () => reset('priority')}
              onretry={() => void readFields()}
            />
            {#if mapping.priorityField !== null}
              {#each mapping.values as priority, position (`${mapping.priorityField.id}:${priority.rawValue}`)}
                <PriorityValueRow
                  id="{id}-value-{position}"
                  {scope}
                  fieldId={mapping.priorityField.id}
                  {priority}
                  {flow}
                  {busy}
                  {save}
                />
              {:else}
                <li><span class="detail">No values seen yet.</span></li>
              {/each}
            {/if}
          </ul>
        </div>
        <div role="group" aria-labelledby="{id}-due">
          <h4 id="{id}-due">Due date</h4>
          <ul class="mapping-rows">
            <MappingRow
              id="{id}-due-field"
              label="Date field"
              value={mapping.dueDateField?.id ?? ''}
              options={optionsFor('date', mapping.dueDateField, 'None')}
              disabled={busy}
              selectLocked={fields === null}
              changed={mapping.dueDateField !== null}
              loadProblem={mapping.dueDateField === null ? null : fieldsProblem}
              onchoose={async (picked) => choose('due_date', picked)}
              onreset={async () => reset('due_date')}
            />
          </ul>
        </div>
      </div>
    {/if}
  </details>
</section>

<style>
  summary {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch-target);
    list-style: none;
    cursor: pointer;
  }

  summary::-webkit-details-marker {
    display: none;
  }

  .marker {
    display: flex;
    color: var(--ink-muted);
  }

  details[open] > summary .marker {
    transform: rotate(90deg);
  }

  .heading {
    display: grid;
    gap: 2px;
    min-width: 0;
  }

  .parts {
    display: grid;
    gap: var(--space-3);
    margin-top: var(--space-2);
  }

  h4 {
    margin-bottom: var(--space-1);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
  }
</style>
