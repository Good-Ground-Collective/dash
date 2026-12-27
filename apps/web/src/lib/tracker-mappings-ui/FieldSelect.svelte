<script lang="ts">
  import type { ChosenField } from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';
  import type { FieldChoice } from '#lib/tracker-mappings/field-choices.ts';

  let {
    label,
    choice,
    error,
    disabled,
    onchoose,
  }: {
    label: string;
    choice: FieldChoice;
    /** Why the tracker's fields could not be listed, if they could not. */
    error: string | null;
    disabled: boolean;
    onchoose: (field: ChosenField | null) => void;
  } = $props();

  /** The select keeps showing the field in use until the change is made. */
  const choose = (select: HTMLSelectElement) => {
    const chosen = choice.options.find(({ value }) => value === select.value);
    select.value = choice.selected;
    if (chosen !== undefined) {
      onchoose(chosen.field);
    }
  };
</script>

<label data-part="field-select">
  <span data-part="field-select-label">{label}</span>
  <select
    data-part="field-select-control"
    value={choice.selected}
    {disabled}
    onchange={(event) => {
      choose(event.currentTarget);
    }}
  >
    {#each choice.options as option (option.value)}
      <option value={option.value}>{option.label}</option>
    {/each}
  </select>
</label>

{#if error !== null}
  <p data-part="field-select-error">{error}</p>
{/if}

<style>
  [data-part='field-select'] {
    display: grid;
    justify-items: start;
    gap: var(--space-1);
    min-width: 0;
  }

  [data-part='field-select-label'] {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
  }

  [data-part='field-select-control'] {
    max-width: 100%;
    min-width: min(16rem, 100%);
    min-height: var(--touch-target);
    padding: 0 var(--space-2);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--font-size-sm);
  }

  [data-part='field-select-error'] {
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    background: var(--bad-surface);
    color: var(--bad);
    font-size: var(--font-size-sm);
  }
</style>
