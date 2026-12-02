<script lang="ts">
  import type { Snippet } from 'svelte';
  import type {
    HarnessCell,
    HarnessMatrix,
  } from '#lib/benches/harnesses/harness-matrix.ts';

  let {
    matrix,
    label,
    update,
  }: {
    matrix: HarnessMatrix;
    /** Names the table for assistive technology. */
    label: string;
    /** Rendered inside each cell that has the harness installed, so an update control can sit beside the version it would change. Nothing is rendered when absent. */
    update?: Snippet<[HarnessCell]>;
  } = $props();

  const harnesses = $derived(matrix.harnesses);
  const rows = $derived(matrix.rows);
</script>

{#if harnesses.length === 0}
  <p class="empty">No bench has reported its harnesses yet.</p>
{:else}
  <div class="scroll">
    <table class="matrix" aria-label={label}>
      <thead>
        <tr>
          <th scope="col">Bench</th>
          {#each harnesses as harness (harness)}
            <th scope="col"><code>{harness}</code></th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each rows as row (row.benchId)}
          <tr data-bench={row.benchId}>
            <th scope="row">
              <a href={`/benches/${encodeURIComponent(row.benchId)}`}>
                {row.benchName}
              </a>
            </th>
            {#each row.cells as cell (cell.harnessId)}
              <td data-label={cell.harnessId} data-status={cell.status}>
                <span class="label">{cell.harnessId}</span>
                <span class="body">
                  {#if !row.reported}
                    <span class="muted">Not reported</span>
                  {:else if cell.installedVersion === null}
                    <span class="muted">Not installed</span>
                  {:else}
                    <code class="version">{cell.installedVersion}</code>
                    {#if cell.status === 'current'}
                      <span class="note ok">Latest</span>
                    {:else if cell.status === 'behind' && cell.latestVersion !== null}
                      <span class="note warn">Latest {cell.latestVersion}</span>
                    {/if}
                    {#if update}{@render update(cell)}{/if}
                  {/if}
                </span>
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}

<style>
  .empty {
    padding: var(--density-row-block) var(--density-row-inline);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .scroll {
    overflow-x: auto;
  }

  .matrix {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--font-size-sm);
  }

  th,
  td {
    padding: var(--density-row-block) var(--density-row-inline);
    text-align: left;
    vertical-align: top;
    overflow-wrap: anywhere;
  }

  thead th {
    background: var(--faint);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    color: var(--ink-muted);
  }

  tbody tr + tr {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  tbody th a {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    color: var(--ink);
    font-weight: var(--font-weight-medium);
  }

  .label {
    display: none;
  }

  .body {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
  }

  .muted {
    color: var(--ink-muted);
  }

  .version {
    font-family: var(--font-mono);
  }

  .note {
    padding: 0 var(--space-2);
    border-radius: var(--radius-pill);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
  }

  .note.ok {
    background: var(--ok-surface);
    color: var(--ok);
  }

  .note.warn {
    background: var(--warn-surface);
    color: var(--warn);
  }

  @media (width < 48rem) {
    thead {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }

    .matrix,
    tbody,
    tr,
    th,
    td {
      display: block;
    }

    tbody tr {
      padding-block: var(--space-2);
    }

    td {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--space-3);
      padding-block: var(--space-2);
    }

    .label {
      display: inline;
      flex: none;
      font-family: var(--font-mono);
      color: var(--ink-muted);
    }

    .body {
      justify-content: flex-end;
      text-align: right;
    }
  }
</style>
