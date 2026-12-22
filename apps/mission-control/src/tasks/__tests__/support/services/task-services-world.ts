import { vi } from 'vitest';
import { z } from 'zod';

import { InMemoryObjectiveLinks } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { RecordedTaskChanges } from '#src/tasks/__tests__/support/services/recorded-task-changes.ts';
import { TaskBenchPrincipals } from '#src/tasks/__tests__/support/services/task-bench-principals.ts';
import {
  taskEpoch,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import {
  type BenchTaskQueue,
  LeasedBenchTaskQueue,
} from '#src/tasks/services/bench-task-queue/bench-task-queue.ts';
import { StoredObjectiveLinks } from '#src/tasks/services/objective-links/objective-links.ts';
import { PrincipalOwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { ListenedTaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import {
  StoredOwnedTaskSettings,
  type OwnedTaskSettings,
} from '#src/tasks/services/owned-task-settings/owned-task-settings.ts';
import {
  OwnedTaskQueue,
  type TaskQueue,
} from '#src/tasks/services/task-queue/task-queue.ts';
import {
  EndingTaskSweep,
  type TaskSweep,
} from '#src/tasks/services/task-sweep/task-sweep.ts';

const taskServicesWorldPropsSchema = z.object({
  unpairedBenches: z.custom<ReadonlySet<string>>().optional(),
});

/** The task services over the in-memory repositories, a `Date` that `startClock()` fakes from `taskEpoch` until the test calls `vi.useRealTimers()`, and a listener that records what it hears. */
export class TaskServicesWorld {
  readonly world = new InMemoryTaskWorld();
  readonly clock = {
    now: (): Date => new Date(),
    advance: (milliseconds: number): void => {
      vi.advanceTimersByTime(milliseconds);
    },
  };
  readonly heard = new RecordedTaskChanges();
  readonly changes = new ListenedTaskChanges();
  readonly queue: TaskQueue;
  readonly settings: OwnedTaskSettings;
  readonly benchQueue: BenchTaskQueue;
  readonly sweep: TaskSweep;
  /** The bench accounts the services look up, with a record of each lookup. */
  readonly principals: TaskBenchPrincipals;

  constructor(props: z.input<typeof taskServicesWorldPropsSchema> = {}) {
    const parsed = taskServicesWorldPropsSchema.parse(props);
    const principals = new TaskBenchPrincipals({
      unpaired: parsed.unpairedBenches,
    });
    this.principals = principals;
    const { changes } = this;
    changes.listen(this.heard);
    const { threads, tasks, settings, benchSettings } = this.world;
    const announcements = new ThreadedTaskAnnouncements({ threads, changes });

    const benches = new PrincipalOwnedTaskBenches({ principals, settings });
    this.settings = new StoredOwnedTaskSettings({
      benches,
      settings,
      benchSettings,
    });
    this.queue = new OwnedTaskQueue({
      benches,
      threads,
      tasks,
      announcements,
      objectives: new StoredObjectiveLinks({
        objectives: new InMemoryObjectiveLinks({
          visibleTo: () => taskIds.ada,
        }),
      }),
    });
    this.benchQueue = new LeasedBenchTaskQueue({
      tasks,
      benchSettings,
      announcements,
    });
    this.sweep = new EndingTaskSweep({ tasks, principals, announcements });
  }

  /** Fakes `Date` from `taskEpoch`; the test restores it with `vi.useRealTimers()` in an `afterEach`. */
  startClock(): void {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(taskEpoch);
  }

  /** Ada asks her desk bench a question, in a new thread or as a follow-up in `threadId`, and answers the task as queued. */
  async asked(
    props: { question?: string; threadId?: string | undefined } = {},
  ): Promise<Task> {
    const question = props.question ?? 'Which queue suits a long run?';
    const request = {
      ownerUserId: taskIds.ada,
      question,
      benchId: taskIds.deskBench,
    };
    if (props.threadId === undefined) {
      return (await this.queue.create(request)).task;
    }
    return this.queue.followUp({ ...request, threadId: props.threadId });
  }

  /** The desk bench claims a new task of Ada's. */
  async claimed(
    props: { question?: string; threadId?: string | undefined } = {},
  ): Promise<{ task: Task; claimId: string }> {
    const task = await this.asked(props);
    const { payload } = await this.benchQueue.claim({
      benchId: taskIds.deskBench,
      taskId: task.id,
    });
    return { task, claimId: payload.claimId };
  }

  /** The desk bench claims a new task of Ada's and ends it as `outcome`. */
  async ended(props: {
    outcome: 'done' | 'failed';
    question?: string;
    threadId?: string | undefined;
    answer?: string;
  }): Promise<Task> {
    const { task, claimId } = await this.claimed(props);
    return this.benchQueue.finish({
      benchId: taskIds.deskBench,
      taskId: task.id,
      claimId,
      outcome: props.outcome,
      ...(props.outcome === 'failed'
        ? { failure: { code: 'runner_error', message: 'It crashed' } }
        : { answer: props.answer ?? 'An answer.' }),
    });
  }

  async stored(taskId: string): Promise<Task | null> {
    return this.world.tasks.find(taskIds.ada, taskId);
  }
}
