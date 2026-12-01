<script lang="ts">
  import type {
    AgentLiveness,
    AgentStatus,
  } from '#lib/agents/agent-session-contracts.ts';
  import { AgentWording } from '#lib/agents/agent-wording.ts';
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';

  let {
    status,
    liveness,
  }: { status: AgentStatus | null; liveness: AgentLiveness } = $props();

  let chip = $derived(AgentWording.stateChip(status, liveness));
</script>

<span class="pills">
  <AgentTonePill label={chip.label} tone={chip.tone} hint={chip.hint} />
  {#if chip.note !== null}
    <span class="note">{chip.note}</span>
  {/if}
</span>

<style>
  .pills {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
  }

  .note {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
    white-space: nowrap;
  }
</style>
