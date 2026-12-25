<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance } from '$app/forms';
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';
  import type { MissionChat } from '#lib/api/objective-missions/objective-mission-contracts.ts';
  import { MissionChatState } from '#lib/objectives/mission/chat/mission-chat-state.ts';
  import MissionStopConfirm from '#lib/objectives-ui/mission-chat/MissionStopConfirm.svelte';

  let {
    chat,
    message = null,
  }: {
    chat: MissionChat;
    /** Why Mission Control didn't take the control the person asked for. */
    message?: string | null;
  } = $props();

  let view = $derived(new MissionChatState({ chat }));
</script>

<div class="chat" data-part="mission-chat" data-standing={view.standing}>
  <p class="who">
    {#if view.agentName !== null}
      <span class="agent">{view.agentName}</span>
    {/if}
    <span class="bench">{view.benchName}</span>
    <a href={view.href}>Open chat</a>
  </p>

  <div class="row">
    <span class="standing">
      <AgentTonePill label={view.label} tone={view.tone} />
    </span>
    {#if view.canPause}
      <form method="POST" action="?/pauseMission" use:enhance>
        <input type="hidden" name="taskId" value={view.taskId} />
        <button type="submit" class="auth-button quiet small">Pause</button>
      </form>
    {/if}
    {#if view.canResume}
      <form method="POST" action="?/resumeMission" use:enhance>
        <input type="hidden" name="taskId" value={view.taskId} />
        <button type="submit" class="auth-button quiet small">Resume</button>
      </form>
    {/if}
    {#if view.canStop}
      <MissionStopConfirm
        label="Stop"
        confirmLabel="Stop mission"
        taskId={view.taskId}
      />
    {/if}
  </div>

  {#if message !== null}
    <p class="refusal auth-error" role="alert">{message}</p>
  {/if}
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

  a {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    margin-left: auto;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
  }

  .standing {
    margin-right: auto;
  }

  .refusal {
    margin: 0;
    font-size: var(--font-size-xs);
  }
</style>
