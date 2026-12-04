<script lang="ts">
  import type { RetiredKind } from '#lib/api/needs-you-diagnostics/needs-you-diagnostics-contracts.ts';
  import { DiagnosticsWording } from '#lib/needs-you-diagnostics/diagnostics-wording.ts';

  let {
    kinds,
    windowDays,
  }: { kinds: readonly RetiredKind[]; windowDays: number } = $props();
</script>

<ul class="kinds">
  {#each kinds as kind (kind.kind)}
    <li class="kind">
      <p class="line">
        <span class="label">{kind.label}</span>
        <span class="count">
          {DiagnosticsWording.retiredCount(kind, windowDays)}
        </span>
      </p>
      <p class="muted small">{kind.reason}</p>
      {#if kind.link !== null}
        <p class="actions">
          <a class="open" href={kind.link.href}>{kind.link.label}</a>
        </p>
      {/if}
    </li>
  {/each}
</ul>

<style>
  .kinds {
    display: grid;
    gap: 0;
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .kind {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
    padding: var(--space-3) 0;
  }

  .kind:not(:first-child) {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .line {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: baseline;
    justify-content: space-between;
  }

  .label {
    overflow-wrap: anywhere;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
  }

  .count {
    font-size: var(--font-size-sm);
    font-variant-numeric: tabular-nums;
  }

  .muted {
    overflow-wrap: anywhere;
    color: var(--ink-muted);
  }

  .small {
    font-size: var(--font-size-xs);
  }

  .open {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-medium);
    color: var(--ink);
  }
</style>
