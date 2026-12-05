<script lang="ts">
  import type { AgentSummary } from '#lib/agents/agent-sessions.ts';

  let { summary }: { summary: AgentSummary } = $props();
</script>

<p class="summary">
  {summary.working} working ·
  <span class="waiting" data-waiting={summary.waitingOnYou > 0}>
    {summary.waitingOnYou} waiting on you
  </span>
  · {summary.idle} idle
</p>

<style>
  .summary {
    color: var(--ink-muted);
  }

  .waiting[data-waiting='true'] {
    font-weight: var(--font-weight-semibold);
    color: var(--warn);
  }
</style>
