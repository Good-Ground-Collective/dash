<script lang="ts">
  import {
    type TrackerValueSource,
    trackerValueSourceSchema,
  } from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';
  import SolidIcon from '#lib/shell/SolidIcon.svelte';
  import ValuePicker from '#lib/tracker-mappings-ui/ValuePicker.svelte';
  import type { StageRow } from '#lib/tracker-mappings/mapping-view.ts';
  import { SourceLabels } from '#lib/tracker-mappings/source-labels.ts';

  let {
    row,
    withSource,
    disabled,
    onplace,
    onremove,
    onsource,
  }: {
    row: StageRow;
    /** Whether the row chooses where it reads its values, as a GitHub row does. */
    withSource: boolean;
    disabled: boolean;
    onplace: (value: string) => void;
    onremove: (value: string) => void;
    onsource: (source: TrackerValueSource) => void;
  } = $props();
</script>

<tr data-part="status-row">
  <th scope="row" data-part="status-stage">{row.label}</th>
  {#if withSource}
    <td data-part="status-source">
      <select
        data-part="status-source-select"
        aria-label="{row.label} source"
        value={row.source}
        {disabled}
        onchange={(event) => {
          const select = event.currentTarget;
          const chosen = trackerValueSourceSchema.parse(select.value);
          select.value = row.source;
          onsource(chosen);
        }}
      >
        {#each SourceLabels.GITHUB as source (source)}
          <option value={source}>{SourceLabels.of(source)}</option>
        {/each}
      </select>
    </td>
  {/if}
  <td data-part="status-values">
    <div data-part="status-chips">
      <ul data-part="status-chip-list" aria-label="{row.label} values">
        {#each row.values as value (value)}
          <li data-part="status-chip">
            <span data-part="status-chip-name">{value}</span>
            <button
              type="button"
              data-part="status-chip-remove"
              aria-label="Remove {value} from {row.label}"
              {disabled}
              onclick={() => {
                onremove(value);
              }}
            >
              <SolidIcon name="close" />
            </button>
          </li>
        {/each}
      </ul>
      <ValuePicker
        label="Add a value to {row.label}"
        offered={row.offered}
        {disabled}
        onpick={onplace}
      />
    </div>
  </td>
</tr>

<style>
  [data-part='status-stage'],
  [data-part='status-source'],
  [data-part='status-values'] {
    padding: var(--density-row-block) var(--space-3);
    border-top: var(--border-divider) solid var(--line-divider);
    text-align: left;
    vertical-align: middle;
  }

  [data-part='status-stage'] {
    font-weight: var(--font-weight-semibold);
    white-space: nowrap;
  }

  [data-part='status-source'] {
    width: 1%;
  }

  [data-part='status-source-select'] {
    min-height: var(--touch-target);
    padding: 0 var(--space-2);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--font-size-sm);
  }

  [data-part='status-chips'] {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  [data-part='status-chip-list'] {
    display: contents;
    list-style: none;
  }

  [data-part='status-chip'] {
    display: inline-flex;
    align-items: center;
    max-width: 100%;
    min-width: 0;
    padding-left: var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-pill);
    background: var(--faint);
    font-size: var(--font-size-sm);
  }

  [data-part='status-chip-name'] {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  [data-part='status-chip-remove'] {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: var(--touch-target);
    height: var(--touch-target);
    padding: 0;
    border: 0;
    border-radius: var(--radius-pill);
    background: none;
    color: var(--ink-muted);
    cursor: pointer;
  }

  [data-part='status-chip-remove']:hover:not(:disabled) {
    color: var(--ink);
  }

  @media (width < 45rem) {
    [data-part='status-row'] {
      display: grid;
      gap: var(--space-2);
      padding: var(--space-3);
      border: var(--border-hairline) solid var(--line);
      border-radius: var(--radius-control);
      background: var(--surface);
    }

    [data-part='status-stage'],
    [data-part='status-source'],
    [data-part='status-values'] {
      display: block;
      width: auto;
      padding: 0;
      border: 0;
    }

    [data-part='status-source-select'] {
      width: 100%;
    }
  }
</style>
