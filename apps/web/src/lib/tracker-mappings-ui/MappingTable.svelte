<script lang="ts">
  import type { Snippet } from 'svelte';

  let { columns, children }: { columns: string[]; children: Snippet } =
    $props();
</script>

<table data-part="mapping-table">
  <thead data-part="mapping-table-head">
    <tr>
      {#each columns as column (column)}
        <th scope="col" data-part="mapping-table-column">{column}</th>
      {/each}
    </tr>
  </thead>
  <tbody data-part="mapping-table-body">
    {@render children()}
  </tbody>
</table>

<style>
  [data-part='mapping-table'] {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
  }

  [data-part='mapping-table-column'] {
    padding: var(--space-2) var(--space-3);
    text-align: left;
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  @media (width < 45rem) {
    [data-part='mapping-table-head'] {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }

    [data-part='mapping-table'],
    [data-part='mapping-table-body'] {
      display: grid;
      gap: var(--space-2);
    }

    [data-part='mapping-table'] {
      background: none;
      border: 0;
    }
  }
</style>
