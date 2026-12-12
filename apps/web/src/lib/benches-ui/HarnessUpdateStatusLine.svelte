<script lang="ts">
  import type { HarnessUpdateStatus } from '#lib/benches/harnesses/bench-harness-view.ts';

  let { update }: { update: HarnessUpdateStatus } = $props();
</script>

<span class="status" role="status">{update.label}</span>
{#if update.detail !== null && update.detail !== ''}
  <pre class="detail">{update.detail}</pre>
{/if}

<style>
  .status {
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
  }

  .detail {
    flex: 1 1 100%;
    max-width: 100%;
    max-height: 10rem;
    margin: 0;
    padding: var(--space-3);
    overflow: auto;
    border-radius: var(--radius-control);
    background: var(--bad-surface);
    color: var(--bad);
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    text-align: left;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
