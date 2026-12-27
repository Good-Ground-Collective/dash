<script lang="ts">
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';
  import type { MissionChatState } from '#lib/objectives/mission/chat/mission-chat-state.ts';

  let { view }: { view: MissionChatState } = $props();
</script>

<div class="chat" data-part="mission-chat" data-standing={view.standing}>
  <p class="who">
    {#if view.agentName !== null}
      <span class="agent">{view.agentName}</span>
    {/if}
    <span class="bench">{view.benchName}</span>
    <a href={view.href}>Open chat</a>
  </p>

  <div class="standing">
    <AgentTonePill label={view.label} tone={view.tone} />
  </div>
</div>

<style>
  .chat {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
  }

  .who {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-3);
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
    overflow-wrap: anywhere;
  }

  .agent {
    color: var(--ink);
    font-weight: var(--font-weight-medium);
  }

  .standing :global(.pill) {
    white-space: normal;
    overflow-wrap: anywhere;
  }

  a {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    margin-left: auto;
  }
</style>
