<script lang="ts">
  import type { ThreadSummary } from '#lib/api/tasks/task-contracts.ts';
  import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';
  import { TaskBenchPresence } from '#lib/tasks/task-bench-presence.ts';
  import { TaskStateView } from '#lib/tasks/task-state-view.ts';
  import { TaskWording } from '#lib/tasks/task-wording.ts';

  let {
    threads,
    benches,
    showing,
    empty = null,
    answerLinks = false,
  }: {
    threads: ThreadSummary[];
    benches: TaskBenchChoices | null;
    showing: 'open' | 'answered';
    /** What to say when there are no threads, instead of the Tasks page's wording. */
    empty?: string | null;
    /** Show each thread's next-step link: the answer document once done, or the question it waits on you for. */
    answerLinks?: boolean;
  } = $props();

  const rows = $derived(
    threads.map((thread) => ({
      thread,
      state:
        thread.latestTask === null
          ? null
          : TaskStateView.of({
              task: thread.latestTask,
              benchOnline: TaskBenchPresence.isOnline({
                choices: benches,
                benchId: thread.latestTask.benchId,
              }),
            }),
    })),
  );
</script>

{#if rows.length === 0}
  <p class="empty">
    {empty ??
      (showing === 'open'
        ? 'No open research threads. Ask something above.'
        : 'No answered threads yet.')}
  </p>
{:else}
  <ul class="threads" aria-label="Research threads">
    {#each rows as { thread, state } (thread.id)}
      <li class="thread">
        <a class="title" href={`/tasks/${thread.id}`}>{thread.title}</a>
        <span class="meta">
          {#if state !== null}
            <span class="state" data-state={state.kind}>{state.label}</span>
            {#if answerLinks && state.link !== null}
              <a class="answer" href={state.link.href}>{state.link.text}</a>
            {/if}
          {/if}
          <time datetime={thread.updatedAt}>
            {TaskWording.time(thread.updatedAt)}
          </time>
        </span>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .threads {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .thread {
    display: grid;
    gap: var(--space-1);
    padding: var(--space-3) var(--space-4);
    border-top: var(--border-hairline) solid var(--line);
    min-width: 0;
  }

  .title {
    min-height: var(--touch-target);
    display: inline-flex;
    align-items: center;
    font-weight: var(--font-weight-medium);
    overflow-wrap: anywhere;
  }

  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .answer {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
  }

  .state[data-state='waiting-on-you'] {
    color: var(--warn);
  }

  .state[data-state='failed'] {
    color: var(--bad);
  }

  .state[data-state='done'] {
    color: var(--ok);
  }

  .empty {
    margin: 0;
    padding: var(--space-4);
    color: var(--ink-muted);
  }
</style>
