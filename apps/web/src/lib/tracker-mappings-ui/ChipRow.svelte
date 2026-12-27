<script lang="ts">
  import type { Snippet } from 'svelte';
  import SolidIcon from '#lib/shell/SolidIcon.svelte';
  import ValuePicker from '#lib/tracker-mappings-ui/ValuePicker.svelte';
  import type { OfferedValue } from '#lib/tracker-mappings/mapping-view.ts';

  let {
    label,
    values,
    offered,
    disabled,
    onplace,
    onremove,
    source,
    readOnly = false,
  }: {
    label: string;
    values: string[];
    offered: OfferedValue[];
    disabled: boolean;
    onplace: (value: string) => void;
    onremove: (value: string) => void;
    /** A cell between the name and the values, as a GitHub stage row has. */
    source?: Snippet | undefined;
    /** The values follow a fixed rule, so none can be removed or added. */
    readOnly?: boolean;
  } = $props();
</script>

<tr data-part="chip-row">
  <th scope="row" data-part="chip-row-name">{label}</th>
  {#if source !== undefined}
    <td data-part="chip-row-source">
      {@render source()}
    </td>
  {/if}
  <td data-part="chip-row-values">
    <div data-part="chip-row-chips">
      <ul data-part="chip-row-chip-list" aria-label="{label} values">
        {#each values as value (value)}
          <li data-part="chip-row-chip" data-read-only={readOnly || undefined}>
            <span data-part="chip-row-chip-name">{value}</span>
            {#if !readOnly}
              <button
                type="button"
                data-part="chip-row-chip-remove"
                aria-label="Remove {value} from {label}"
                {disabled}
                onclick={() => {
                  onremove(value);
                }}
              >
                <SolidIcon name="close" />
              </button>
            {/if}
          </li>
        {/each}
      </ul>
      {#if !readOnly}
        <ValuePicker
          label="Add a value to {label}"
          {offered}
          {disabled}
          onpick={onplace}
        />
      {/if}
    </div>
  </td>
</tr>

<style>
  [data-part='chip-row-name'],
  [data-part='chip-row-source'],
  [data-part='chip-row-values'] {
    padding: var(--density-row-block) var(--space-3);
    border-top: var(--border-divider) solid var(--line-divider);
    text-align: left;
    vertical-align: middle;
  }

  [data-part='chip-row-name'] {
    font-weight: var(--font-weight-semibold);
    white-space: nowrap;
  }

  [data-part='chip-row-source'] {
    width: 1%;
  }

  [data-part='chip-row-chips'] {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  [data-part='chip-row-chip-list'] {
    display: contents;
    list-style: none;
  }

  [data-part='chip-row-chip'] {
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

  [data-part='chip-row-chip'][data-read-only] {
    padding: var(--space-1) var(--space-3);
  }

  [data-part='chip-row-chip-name'] {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  [data-part='chip-row-chip-remove'] {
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

  [data-part='chip-row-chip-remove']:hover:not(:disabled) {
    color: var(--ink);
  }

  @media (width < 45rem) {
    [data-part='chip-row'] {
      display: grid;
      gap: var(--space-2);
      padding: var(--space-3);
      border: var(--border-hairline) solid var(--line);
      border-radius: var(--radius-control);
      background: var(--surface);
    }

    [data-part='chip-row-name'],
    [data-part='chip-row-source'],
    [data-part='chip-row-values'] {
      display: block;
      width: auto;
      padding: 0;
      border: 0;
    }
  }
</style>
