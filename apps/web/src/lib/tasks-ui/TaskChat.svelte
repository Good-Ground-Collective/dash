<script lang="ts">
  import { untrack } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import { HttpTaskChat } from '#lib/api/tasks/http-task-chat.ts';
  import type {
    ChatTask,
    TranscriptEntry,
  } from '#lib/api/tasks/task-chat-contracts.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import ChatComposer from '#lib/tasks-ui/ChatComposer.svelte';
  import ChatEntry from '#lib/tasks-ui/ChatEntry.svelte';
  import ChatQuestion from '#lib/tasks-ui/ChatQuestion.svelte';
  import { TaskChatSvelte } from '#lib/tasks/chat/task-chat.svelte.ts';

  /** A chat on the thread page: its lines in order, the text the agent is writing now, the question it is waiting on, and the box to write back in. Writing to a paused chat picks it back up; a chat that has ended takes no more. */
  let {
    task,
    entries,
    ended,
    paused,
  }: {
    task: ChatTask;
    entries: TranscriptEntry[];
    ended: boolean;
    paused: boolean;
  } = $props();

  const stream = getLiveEventStream();
  const browserChat = HttpTaskChat.inBrowser({ baseUrl: API_BASE_URL });
  const chat = new TaskChatSvelte({
    taskId: untrack(() => task.id),
    initial: untrack(() => entries),
    reads: browserChat,
    writes: browserChat,
  });

  $effect(() => chat.follow(stream));
</script>

<section class="chat" aria-labelledby="chat-title" data-part="task-chat">
  <h2 id="chat-title">Chat</h2>

  <ol class="lines" aria-label="Transcript">
    {#each chat.entries as entry (entry.id)}
      <ChatEntry
        role={entry.role}
        text={entry.text}
        toolName={entry.toolName}
      />
    {/each}
    {#each chat.unsent as message (message.key)}
      <ChatEntry role="owner" text={message.text} pending />
    {/each}
    {#if chat.streaming !== ''}
      <ChatEntry role="agent" text={chat.streaming} pending />
    {/if}
  </ol>

  <ChatQuestion
    questionIds={task.openQuestions.map(({ questionId }) => questionId)}
  />

  {#if ended}
    <p class="ended" data-part="chat-ended">This chat has ended.</p>
  {:else}
    <ChatComposer
      {chat}
      placeholder={paused
        ? 'Paused. Write a message to pick the chat back up.'
        : 'Write to the agent'}
    />
  {/if}
</section>

<style>
  .chat {
    display: grid;
    gap: var(--space-4);
    min-width: 0;
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .lines {
    display: grid;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    min-width: 0;
  }

  .ended {
    margin: 0;
    color: var(--ink-muted);
  }
</style>
