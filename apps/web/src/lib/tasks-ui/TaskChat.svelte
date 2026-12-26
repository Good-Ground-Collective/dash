<script lang="ts">
  import { untrack } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import { HttpArtifactLibrary } from '#lib/api/artifacts/http-artifact-library.ts';
  import { HttpTaskChat } from '#lib/api/tasks/http-task-chat.ts';
  import type {
    ChatTask,
    TranscriptEntry,
  } from '#lib/api/tasks/task-chat-contracts.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import ChatComposer from '#lib/tasks-ui/ChatComposer.svelte';
  import ChatEntry from '#lib/tasks-ui/ChatEntry.svelte';
  import ChatQuestion from '#lib/tasks-ui/ChatQuestion.svelte';
  import ChatArtifactEntry from '#lib/tasks-ui/chat-artifacts/ChatArtifactEntry.svelte';
  import { ChatArtifactsSvelte } from '#lib/tasks/chat/chat-artifacts.svelte.ts';
  import { ChatTranscriptItems } from '#lib/tasks/chat/chat-transcript-items.ts';
  import { TaskChatSvelte } from '#lib/tasks/chat/task-chat.svelte.ts';

  /** A chat on the thread page: its lines in order with what the agent published among them, the text the agent is writing now, the question it is waiting on, and the box to write back in. Writing to a paused chat picks it back up; a chat that has ended takes no more. */
  let {
    task,
    entries,
    ended,
    paused,
    viewerId,
  }: {
    task: ChatTask;
    entries: TranscriptEntry[];
    ended: boolean;
    paused: boolean;
    /** Who is reading, so their own lines carry no name. */
    viewerId: string | null;
  } = $props();

  const stream = getLiveEventStream();
  const browserChat = HttpTaskChat.inBrowser({ baseUrl: API_BASE_URL });
  const chat = new TaskChatSvelte({
    taskId: untrack(() => task.id),
    initial: untrack(() => entries),
    reads: browserChat,
    writes: browserChat,
  });

  const artifacts = new ChatArtifactsSvelte({
    taskId: untrack(() => task.id),
    library: HttpArtifactLibrary.inBrowser({ baseUrl: API_BASE_URL }),
  });

  const items = $derived(
    ChatTranscriptItems.of({ entries: chat.entries, cards: artifacts.cards }),
  );

  $effect(() => chat.follow(stream));
  $effect(() => artifacts.follow(stream));
  $effect(() => {
    void artifacts.questionsChanged(
      task.openQuestions.map(({ questionId }) => questionId),
    );
  });
  $effect(() => () => chat.release());
</script>

<section class="chat" aria-labelledby="chat-title" data-part="task-chat">
  <h2 id="chat-title">Chat</h2>

  <ol class="lines" aria-label="Transcript">
    {#each items as item (item.key)}
      {#if item.kind === 'line'}
        <ChatEntry
          role={item.entry.role}
          text={item.entry.text}
          toolName={item.entry.toolName}
          imageUrls={item.entry.imageIds.map((id) => chat.imageUrl(id))}
          author={item.entry.author && item.entry.author.userId !== viewerId
            ? item.entry.author.name
            : null}
        />
      {:else}
        <ChatArtifactEntry card={item.card} />
      {/if}
    {/each}
    {#each chat.unsent as message (message.key)}
      <ChatEntry
        role="owner"
        text={message.text}
        imageUrls={message.imageUrls}
        pending
      />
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
      imagesAvailable={task.imagesAvailable}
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
