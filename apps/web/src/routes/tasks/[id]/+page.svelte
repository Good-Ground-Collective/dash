<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance } from '$app/forms';
  import { invalidate } from '$app/navigation';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import HomeSection from '#lib/home-ui/HomeSection.svelte';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { LiveFeedRefresh } from '#lib/live/live-feed-refresh.ts';
  import { QuestionLiveEvents } from '#lib/questions/answering/closing/question-live-events.ts';
  import PageTitle from '#lib/shell/PageTitle.svelte';
  import TaskChat from '#lib/tasks-ui/TaskChat.svelte';
  import { TaskChatLiveEvents } from '#lib/tasks/chat/task-chat-live-events.ts';
  import FollowUpBox from '#lib/tasks-ui/FollowUpBox.svelte';
  import ThreadTask from '#lib/tasks-ui/ThreadTask.svelte';
  import { TaskThreadDependencies } from '#lib/tasks/thread/task-thread-dependencies.ts';
  import { TaskThreadRefresh } from '#lib/tasks/thread/task-thread-refresh.ts';
  import { TaskStateView } from '#lib/tasks/task-state-view.ts';
  import { TaskBenchPresence } from '#lib/tasks/task-bench-presence.ts';
  import { TasksLiveEvents } from '#lib/tasks/tasks-live-events.ts';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  const liveEvents = getLiveEventStream();

  /** The thread the page shows, or `null` while it failed to load. */
  function openThreadId(): string | null {
    return data.thread.status === 'loaded' ? data.thread.thread.id : null;
  }

  /** The chat task the page shows, or `null` with none loaded. */
  function shownChatId(): string | null {
    return data.chat?.status === 'loaded' ? data.chat.task.id : null;
  }

  /** The questions of the chat the page shows, or `null` while that chat failed to load. */
  function shownQuestionIds(): string[] | null {
    if (!chatting) return [];
    if (data.chat?.status !== 'loaded') return null;
    return data.chat.task.questions.map(({ questionId }) => questionId);
  }

  $effect(() =>
    new LiveFeedRefresh({
      stream: liveEvents,
      definitions: [
        TasksLiveEvents.updatedIn(openThreadId),
        TasksLiveEvents.threadChangedIn(openThreadId),
        QuestionLiveEvents.closedAmong(shownQuestionIds),
        TaskChatLiveEvents.sessionOptionsUpdatedFor(shownChatId),
      ],
      refresh: () => TaskThreadRefresh.reload(),
    }).start(),
  );

  const waitingToStart = $derived(
    data.thread.status === 'loaded' &&
      data.thread.tasks.some((task) => task.state === 'queued'),
  );

  $effect(() => {
    if (!waitingToStart) return;
    return new ClockRefresh({
      refresh: () => void TaskThreadRefresh.reload(),
      intervalMs: 60_000,
    }).start();
  });

  const latest = $derived(
    data.thread.status === 'loaded' ? (data.thread.tasks.at(-1) ?? null) : null,
  );

  const chatting = $derived(latest?.kind === 'chat');
  const chatLines = $derived(
    data.chat?.status === 'loaded' &&
      data.transcript?.status === 'loaded' &&
      data.transcript.taskId === data.chat.task.id
      ? data.transcript.entries
      : null,
  );

  /** A new latest chat task has no lines read yet, so read them once. */
  function readTranscriptOfNewChat(): void {
    if (data.chat?.status !== 'loaded' || chatLines !== null) return;
    if (data.transcript?.status === 'failed') return;
    void invalidate(TaskThreadDependencies.TRANSCRIPT);
  }
  $effect(readTranscriptOfNewChat);
  const chatState = $derived(
    latest === null || !chatting
      ? null
      : TaskStateView.of({ task: latest, benchOnline: true }).kind,
  );
</script>

<PageTitle
  title={`${data.thread.status === 'loaded' ? data.thread.thread.title : 'Research'} · Tasks`}
/>

<section class="thread" aria-labelledby="thread-title">
  <a class="back" href="/tasks">← Tasks</a>

  {#if data.thread.status === 'failed'}
    <div class="notice" role="status">
      <h1 id="thread-title" class="title">This thread didn’t load</h1>
      <p class="body">
        Mission Control didn’t send it. Reload to try again; the rest of Dash
        still works.
      </p>
    </div>
  {:else}
    <header class="intro">
      <h1 id="thread-title">{data.thread.thread.title}</h1>
      <p class="muted" data-part="thread-status">
        {data.thread.thread.status === 'answered' ? 'Answered' : 'Open'}
      </p>
      {#if data.thread.thread.status === 'open'}
        <form
          method="POST"
          action="?/markAnswered"
          use:enhance={TaskThreadRefresh.submitted}
        >
          <button type="submit" class="auth-button quiet small">
            Mark answered
          </button>
        </form>
      {/if}
      {#if form?.taskForm?.form === 'markAnswered' && form.taskForm.message !== null}
        <p class="auth-error" role="alert">{form.taskForm.message}</p>
      {/if}
    </header>

    <HomeSection id="tasks-list-title" title="Tasks">
      {#snippet aside()}Oldest first{/snippet}
      {#each data.thread.tasks as task (task.id)}
        <ThreadTask
          {task}
          benchOnline={TaskBenchPresence.isOnline({
            choices: data.benches,
            benchId: task.benchId,
          })}
          refusal={form?.taskForm?.taskId === task.id ? form.taskForm : null}
        />
      {/each}
    </HomeSection>

    {#if chatting}
      {#if data.chat?.status === 'loaded' && chatLines !== null}
        {#key data.chat.task.id}
          <TaskChat
            task={data.chat.task}
            entries={chatLines}
            ended={chatState === 'done' ||
              chatState === 'failed' ||
              chatState === 'cancelled'}
            viewerId={data.viewer?.id ?? null}
          />
        {/key}
      {:else if data.chat?.status === 'loaded' && data.transcript?.status !== 'failed'}
        <p class="muted" role="status">Loading the chat…</p>
      {:else}
        <div class="notice" role="status">
          <h2 class="title">The chat didn’t load</h2>
          <p class="body">
            Mission Control didn’t send it. Reload to try again.
          </p>
        </div>
      {/if}
    {:else}
      <FollowUpBox
        benches={data.benches}
        sameBenchId={latest?.benchId ?? null}
        refusal={form?.taskForm ?? null}
      />
    {/if}
  {/if}
</section>

<style>
  .thread {
    display: grid;
    gap: var(--space-5);
    min-width: 0;
  }

  .back {
    justify-self: start;
    color: var(--ink-muted);
  }

  .intro {
    display: grid;
    justify-items: start;
    gap: var(--space-2);
  }

  h1 {
    font-family: var(--font-display);
    font-size: var(--font-size-xl);
    font-weight: var(--font-weight-semibold);
    letter-spacing: -0.015em;
    line-height: var(--line-height-tight);
    overflow-wrap: anywhere;
  }

  .muted {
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
