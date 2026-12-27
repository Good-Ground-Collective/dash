<script lang="ts">
  import type { ConnectionState } from '#lib/connections/connection-states.ts';

  let { state }: { state: ConnectionState } = $props();
</script>

<span class="pill" data-part="connection-pill" data-tone={state.tone}>
  {state.label}
</span>

<style>
  .pill {
    display: inline-block;
    flex: none;
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--ok-surface);
    color: var(--ok);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    white-space: nowrap;
  }

  .pill[data-tone='warn'] {
    background: var(--warn-surface);
    color: var(--warn);
  }
</style>
