<script lang="ts">
  import { untrack } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import { HttpArtifactLibrary } from '#lib/api/artifacts/http-artifact-library.ts';
  import { HttpTaskChat } from '#lib/api/tasks/http-task-chat.ts';
  import type {
    ChatTask,
    TranscriptEntry,
  } from '#lib/api/tasks/task-chat-contracts.ts';
  import { StudioDialogContext } from '#lib/artifacts/studio/dialog/studio-dialog-context.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { getQuestionClosings } from '#lib/questions/answering/closing/question-closings-context.ts';
  import { getQuestionDeck } from '#lib/questions/answering/question-deck-context.ts';
  import ChatComposer from '#lib/tasks-ui/ChatComposer.svelte';
  import ChatEntry from '#lib/tasks-ui/ChatEntry.svelte';
  import ChatSpeakerRow from '#lib/tasks-ui/ChatSpeakerRow.svelte';
  import ChatArtifactEntry from '#lib/tasks-ui/chat-artifacts/ChatArtifactEntry.svelte';
  import ChatDecisionCard from '#lib/tasks-ui/chat-decisions/ChatDecisionCard.svelte';
  import { ChatDecisions } from '#lib/tasks/chat/decisions/chat-decisions.ts';
  import { ChatArtifactsSvelte } from '#lib/tasks/chat/chat-artifacts.svelte.ts';
  import { ChatLineStoreSvelte } from '#lib/tasks/chat/chat-line-store.svelte.ts';
  import { ChatScrollPinSvelte } from '#lib/tasks/chat/chat-scroll-pin.svelte.ts';
  import {
    type ChatSpeaker,
    ChatSpeakers,
  } from '#lib/tasks/chat/stream/chat-speakers.ts';
  import { ChatTranscriptItems } from '#lib/tasks/chat/chat-transcript-items.ts';
  import { ChatTurns } from '#lib/tasks/chat/stream/chat-turns.ts';
  import { TaskChatSvelte } from '#lib/tasks/chat/task-chat.svelte.ts';
  import type { WaitingMessageChanges } from '#lib/tasks/chat/waiting/chat-waiting-messages.svelte.ts';

  /**
   * A chat: its lines in order with what the agent published and asked among them, the text the
   * agent is writing now, and the box to write back in. Writing to a paused chat picks it back up;
   * a chat that has ended takes no more.
   */
  let {
    task,
    entries = [],
    ended,
    viewerId,
    speaker,
    layout = 'page',
    chat: hosted,
  }: {
    task: ChatTask;
    /** The stored lines the chat starts from, unused when the host passes `chat`. */
    entries?: TranscriptEntry[];
    ended: boolean;
    /** Who is reading, so their own lines carry no name. */
    viewerId: string | null;
    /** Who the agent is shown as, the chat's bench when left out. */
    speaker?: ChatSpeaker;
    /** `window` is a bordered panel, grown to hold its box, whose transcript scrolls. */
    layout?: 'page' | 'window';
    /** The host's own state of this chat, which the host follows and releases. */
    chat?: TaskChatSvelte;
  } = $props();

  const uid = $props.id();
  const titleId = `${uid}-title`;
  const stream = getLiveEventStream();
  const hostedChat = untrack(() => hosted);
  const owned = hostedChat === undefined;
  const chat = hostedChat ?? ownChat();
  const pin = new ChatScrollPinSvelte();

  const artifacts = new ChatArtifactsSvelte({
    taskId: untrack(() => task.id),
    library: HttpArtifactLibrary.inBrowser({ baseUrl: API_BASE_URL }),
  });

  const deck = getQuestionDeck();
  const closings = getQuestionClosings();
  const studioDialog = StudioDialogContext.find();

  const turns = $derived(
    ChatTurns.of({
      items: ChatTranscriptItems.of({
        entries: chat.entries,
        cards: artifacts.cards,
        questions: task.questions,
      }),
      unsent: chat.unsent,
      streaming: chat.streaming,
    }),
  );
  const agent = $derived(
    speaker ?? ChatSpeakers.of({ agentName: null, benchName: task.benchName }),
  );
  /** The question whose card holds focus. */
  let focusedQuestionId = $state<string | null>(null);
  const keyedQuestionId = $derived(
    ChatDecisions.takingKeys({
      questions: task.questions,
      cards: deck.cards,
      closings,
      focused: focusedQuestionId,
    }),
  );

  $effect(() => (owned ? chat.follow(stream) : undefined));
  $effect(() => artifacts.follow(stream));
  $effect(() => {
    void artifacts.questionsChanged(
      task.openQuestions.map(({ questionId }) => questionId),
    );
  });
  $effect(() => () => {
    if (owned) chat.release();
  });

  /**
   * Who else wrote an owner line, or `null` for the reader's own.
   */
  function otherAuthor(entry: TranscriptEntry): string | null {
    return entry.author && entry.author.userId !== viewerId
      ? entry.author.name
      : null;
  }

  /**
   * Only its author can change a waiting message, and only while the chat takes messages.
   */
  function changesTo(entry: TranscriptEntry): WaitingMessageChanges | null {
    if (ended || entry.role !== 'owner' || otherAuthor(entry) !== null) {
      return null;
    }
    return {
      sendNow: () => chat.sendWaitingNow(entry.seq),
      save: (text, options) => chat.edit(entry.seq, text, options),
    };
  }

  function ownChat(): TaskChatSvelte {
    const browserChat = HttpTaskChat.inBrowser({ baseUrl: API_BASE_URL });
    return new TaskChatSvelte({
      taskId: untrack(() => task.id),
      initial: untrack(() => entries),
      reads: browserChat,
      writes: browserChat,
      task: () => task,
    });
  }
</script>

<section
  class="chat"
  class:window={layout === 'window'}
  aria-labelledby={titleId}
  data-part="task-chat"
  data-chat-layout={layout}
>
  <h2 id={titleId}>Chat</h2>

  <ol
    class="lines"
    aria-label="Transcript"
    data-part="chat-transcript"
    {@attach layout === 'window' && pin.attach}
  >
    {#each turns as turn (turn.key)}
      {#if turn.speaker === 'agent'}
        <ChatSpeakerRow speaker={agent} />
      {/if}
      {#each turn.items as item (item.key)}
        {#if item.kind === 'line'}
          <ChatEntry
            role={item.entry.role}
            text={item.entry.text}
            toolName={item.entry.toolName}
            imageUrls={item.entry.imageIds.map((id) => chat.imageUrl(id))}
            author={otherAuthor(item.entry)}
            waiting={ChatLineStoreSvelte.isWaiting(item.entry)}
            changes={changesTo(item.entry)}
            refusal={chat.refusalOf(item.entry.seq)}
          />
        {:else if item.kind === 'artifact'}
          <ChatArtifactEntry card={item.card} />
        {:else if item.kind === 'question'}
          <li
            class="asked"
            onfocusin={() => (focusedQuestionId = item.question.questionId)}
            onfocusout={() => (focusedQuestionId = null)}
          >
            <ChatDecisionCard
              question={item.question}
              keys={item.question.questionId === keyedQuestionId &&
                (studioDialog?.request ?? null) === null}
            />
          </li>
        {:else if item.kind === 'unsent'}
          <ChatEntry
            role="owner"
            text={item.message.text}
            imageUrls={item.message.imageUrls}
            pending
          />
        {:else}
          <ChatEntry role="agent" text={item.text} pending />
        {/if}
      {/each}
    {/each}
  </ol>

  {#if ended}
    <p class="ended" data-part="chat-ended">This chat has ended.</p>
  {:else}
    <ChatComposer {chat} imagesAvailable={task.imagesAvailable} />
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
    --chat-indent: calc(1.625rem + var(--space-2));

    display: grid;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    min-width: 0;
  }

  .lines :global([data-part='chat-artifact']) {
    padding-inline-start: var(--chat-indent);
  }

  .asked {
    min-width: 0;
    padding-inline-start: var(--chat-indent);
    list-style: none;
  }

  .ended {
    margin: 0;
    color: var(--ink-muted);
  }

  .window {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    scroll-margin-top: calc(var(--shell-sticky-top, 0px) + var(--space-3));
    min-height: max(24rem, calc(100dvh - 17rem - var(--chat-chrome, 0rem)));
    padding: var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    background: var(--surface);
  }

  .window .lines {
    flex: 1 1 0;
    align-content: start;
    min-height: 6rem;
    overflow-y: auto;
    contain: size;
    overscroll-behavior: contain;
  }

  @media (width < 40rem) {
    .window {
      min-height: max(
        22rem,
        calc(
          100dvh - 26rem - var(--space-float-clearance) -
            var(--chat-chrome, 0rem)
        )
      );
    }

    .window :global(textarea) {
      height: 3.5rem;
      min-height: 3.5rem;
    }
  }
</style>
