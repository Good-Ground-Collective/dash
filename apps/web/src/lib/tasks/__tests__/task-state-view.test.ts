import { describe, expect, it } from 'vitest';
import { SampleTasks } from '#lib/tasks/__tests__/support/sample-tasks.ts';
import { TaskStateView } from '#lib/tasks/task-state-view.ts';

describe('TaskStateView.of', () => {
  it('reads a queued task on an online bench as Queued, and offers Cancel', () => {
    expect(
      TaskStateView.of({ task: SampleTasks.task(), benchOnline: true }),
    ).toMatchObject({
      kind: 'queued',
      label: 'Queued',
      canCancel: true,
      canRetry: false,
    });
  });

  it('reads a queued task on an offline bench as Waiting for that bench', () => {
    expect(
      TaskStateView.of({ task: SampleTasks.task(), benchOnline: false }),
    ).toMatchObject({
      kind: 'waiting-for-bench',
      label: 'Waiting for Studio Mac',
    });
  });

  it('does not call a running task waiting, whatever the bench says', () => {
    expect(
      TaskStateView.of({
        task: SampleTasks.task({ state: 'running' }),
        benchOnline: false,
      }),
    ).toMatchObject({ label: 'Running', canCancel: true, canRetry: false });
  });

  it('stops offering Cancel once a cancel was asked for', () => {
    expect(
      TaskStateView.of({
        task: SampleTasks.task({
          state: 'running',
          cancelRequestedAt: '2026-12-05T10:05:00.000Z',
        }),
        benchOnline: true,
      }),
    ).toMatchObject({ canCancel: false, note: 'Cancelling' });
  });
});

describe('TaskStateView.of for tasks past queued', () => {
  it('links a task that waits on you to its question', () => {
    expect(
      TaskStateView.of({
        task: SampleTasks.task({
          state: 'waiting_on_you',
          questionId: 'q-1',
        }),
        benchOnline: true,
      }),
    ).toMatchObject({
      label: 'Waiting on you',
      link: { href: '/questions/q-1' },
    });
  });

  it('links a done task to its answer document', () => {
    expect(
      TaskStateView.of({
        task: SampleTasks.task({ state: 'done', resultArtifactId: 'art-1' }),
        benchOnline: true,
      }),
    ).toMatchObject({
      label: 'Done',
      link: { href: '/artifacts/art-1' },
      note: null,
      canCancel: false,
      canRetry: false,
    });
  });

  it('says the answer is being prepared for a done task with no document yet', () => {
    expect(
      TaskStateView.of({
        task: SampleTasks.task({ state: 'done' }),
        benchOnline: true,
      }),
    ).toMatchObject({ link: null, note: 'Answer being prepared' });
  });
});

describe('TaskStateView.of for tasks that ended', () => {
  it('gives a failed task its reason and Retry, and no Cancel', () => {
    expect(
      TaskStateView.of({
        task: SampleTasks.task({
          state: 'failed',
          failureReason: 'time_limit',
        }),
        benchOnline: true,
      }),
    ).toMatchObject({
      label: 'Failed: Ran past its time limit',
      canCancel: false,
      canRetry: true,
    });
  });

  it('gives a cancelled task Retry', () => {
    expect(
      TaskStateView.of({
        task: SampleTasks.task({ state: 'cancelled' }),
        benchOnline: true,
      }),
    ).toMatchObject({ label: 'Cancelled', canCancel: false, canRetry: true });
  });
});

describe('TaskStateView.of links', () => {
  it('encodes reserved characters in the question and answer ids', () => {
    const waiting = TaskStateView.of({
      task: SampleTasks.task({
        state: 'waiting_on_you',
        questionId: 'q/1?x#y',
      }),
      benchOnline: true,
    });
    const done = TaskStateView.of({
      task: SampleTasks.task({ state: 'done', resultArtifactId: 'a/1?x#y' }),
      benchOnline: true,
    });

    expect(waiting.link?.href).toBe('/questions/q%2F1%3Fx%23y');
    expect(done.link?.href).toBe('/artifacts/a%2F1%3Fx%23y');
  });
});
