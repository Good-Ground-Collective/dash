<script lang="ts">
  import TaskChat from '#lib/tasks-ui/TaskChat.svelte';
  import type { ChatSpeaker } from '#lib/tasks/chat/stream/chat-speakers.ts';
  import type { TaskChatSvelte } from '#lib/tasks/chat/task-chat.svelte.ts';
  import { TaskStateView } from '#lib/tasks/task-state-view.ts';
  import type { TaskChatState } from '#lib/server/tasks/task-chat-reader.ts';

  /** The mission chat on its objective's page. */
  let {
    task,
    chat,
    transcriptFailed,
    viewerId,
    speaker,
  }: {
    task: TaskChatState | null;
    /** The page's state of the chat, `null` until its transcript is read. */
    chat: TaskChatSvelte | null;
    transcriptFailed: boolean;
    viewerId: string | null;
    speaker: ChatSpeaker;
  } = $props();

  let chatState = $derived(
    task?.status === 'loaded'
      ? TaskStateView.of({ task: task.task, benchOnline: true }).kind
      : null,
  );
</script>

{#if task?.status === 'loaded' && chat !== null}
  {#key chat}
    <TaskChat
      task={task.task}
      {chat}
      layout="window"
      {viewerId}
      {speaker}
      ended={chatState === 'done' ||
        chatState === 'failed' ||
        chatState === 'cancelled'}
    />
  {/key}
{:else if task?.status !== 'failed' && !transcriptFailed}
  <p class="loading" role="status" data-part="chat-loading">
    Loading the chat…
  </p>
{:else}
  <div class="notice" role="status" data-part="chat-load-failed">
    <h2 class="title">The chat didn’t load</h2>
    <p class="body">Mission Control didn’t send it. Reload to try again.</p>
  </div>
{/if}

<style>
  .loading {
    color: var(--ink-muted);
  }

  .notice {
    display: grid;
    gap: var(--space-1);
    padding: var(--space-4);
    border-radius: var(--radius-control);
    background: var(--warn-surface);
  }

  .title {
    font-size: var(--font-size-md);
    color: var(--warn);
  }

  .body {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }
</style>
