<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance } from '$app/forms';
  import { UsdFormat } from '#lib/currency/usd-format.ts';
  import type { ResearchTask } from '#lib/api/tasks/task-contracts.ts';
  import type { TaskFormOutcome } from '#lib/tasks/task-action-result.ts';
  import { TaskThreadRefresh } from '#lib/tasks/thread/task-thread-refresh.ts';
  import { TaskStateView } from '#lib/tasks/task-state-view.ts';
  import { TaskWording } from '#lib/tasks/task-wording.ts';

  let {
    task,
    benchOnline,
    refusal = null,
  }: {
    task: ResearchTask;
    benchOnline: boolean;
    /** Why a cancel, interrupt or retry of this task was refused. */
    refusal?: TaskFormOutcome | null;
  } = $props();

  const view = $derived(TaskStateView.of({ task, benchOnline }));
</script>

<article class="task">
  <p class="question">{task.question}</p>

  <p class="state" data-part="task-state" data-state={view.kind}>
    <span class="label">{view.label}</span>
    {#if view.link !== null}
      <a href={view.link.href}>{view.link.text}</a>
    {/if}
    {#if view.note !== null}
      <span class="note">{view.note}</span>
    {/if}
  </p>

  {#if task.state === 'failed' && task.failureMessage !== null}
    <p class="failure">{task.failureMessage}</p>
  {/if}

  <dl class="facts">
    <div>
      <dt>Bench</dt>
      <dd>{task.benchName}</dd>
    </div>
    <div>
      <dt>Queued</dt>
      <dd>
        <time datetime={task.queuedAt}>{TaskWording.time(task.queuedAt)}</time>
      </dd>
    </div>
    {#if task.startedAt !== null}
      <div>
        <dt>Started</dt>
        <dd>
          <time datetime={task.startedAt}>
            {TaskWording.time(task.startedAt)}
          </time>
        </dd>
      </div>
    {/if}
    {#if task.endedAt !== null}
      <div>
        <dt>Ended</dt>
        <dd>
          <time datetime={task.endedAt}>{TaskWording.time(task.endedAt)}</time>
        </dd>
      </div>
    {/if}
    {#if task.costUsd !== null}
      <div>
        <dt>Spend</dt>
        <dd>{UsdFormat.spent(task.costUsd)}</dd>
      </div>
    {/if}
  </dl>

  {#if view.canCancel || view.canRetry || view.canInterrupt}
    <div class="actions">
      {#if view.canInterrupt}
        <form
          method="POST"
          action="?/interrupt"
          use:enhance={TaskThreadRefresh.submitted}
        >
          <input type="hidden" name="taskId" value={task.id} />
          <button type="submit" class="auth-button quiet small">
            Interrupt
          </button>
        </form>
      {/if}
      {#if view.canCancel}
        <form
          method="POST"
          action="?/cancel"
          use:enhance={TaskThreadRefresh.submitted}
        >
          <input type="hidden" name="taskId" value={task.id} />
          <button type="submit" class="auth-button quiet small">Cancel</button>
        </form>
      {/if}
      {#if view.canRetry}
        <form
          method="POST"
          action="?/retry"
          use:enhance={TaskThreadRefresh.submitted}
        >
          <input type="hidden" name="taskId" value={task.id} />
          <button type="submit" class="auth-button quiet small">Retry</button>
        </form>
      {/if}
    </div>
  {/if}
  {#if refusal?.message != null}
    <p class="auth-error" role="alert">{refusal.message}</p>
  {/if}
</article>

<style>
  .task {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
    padding: var(--space-4);
    border-top: var(--border-hairline) solid var(--line);
  }

  .question {
    margin: 0;
    font-weight: var(--font-weight-medium);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .state {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    margin: 0;
  }

  .label {
    font-weight: var(--font-weight-semibold);
  }

  .state[data-state='waiting-on-you'] .label {
    color: var(--warn);
  }

  .state[data-state='failed'] .label {
    color: var(--bad);
  }

  .state[data-state='done'] .label {
    color: var(--ok);
  }

  .note,
  .failure {
    margin: 0;
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-4);
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .facts div {
    display: flex;
    gap: var(--space-1);
  }

  dd {
    margin: 0;
  }

  dt {
    font-weight: var(--font-weight-medium);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
</style>
