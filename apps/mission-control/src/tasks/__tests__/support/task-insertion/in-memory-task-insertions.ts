import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type {
  NewTask,
  ResearchThread,
  Task,
} from '#src/tasks/contracts/task.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import {
  PreparationChatAlreadyOpenError,
  TaskOwnershipError,
} from '#src/tasks/errors.ts';
import { InMemoryResearchThreads } from '#src/tasks/__tests__/support/in-memory-research-threads.ts';
import { TaskLeases } from '#src/tasks/__tests__/support/task-leases.ts';
import type {
  NewThreadTask,
  StartedThreadTask,
  TaskInsertionRepository,
} from '#src/tasks/repositories/task-insertion/task-insertion-repository.ts';

const inMemoryTaskInsertionsPropsSchema = z.object({
  stored: z.custom<Map<string, Task>>((value) => value instanceof Map),
  threads: z.custom<Map<string, ResearchThread>>(
    (value) => value instanceof Map,
  ),
  benchWorkspaceOf: z.custom<(benchId: string) => string | null>(
    (value) => value instanceof Function,
  ),
});

/** Stores tasks in memory, all or nothing with their thread's change, as the Postgres repository does. */
export class InMemoryTaskInsertions implements TaskInsertionRepository {
  private readonly stored: Map<string, Task>;
  private readonly threads: Map<string, ResearchThread>;
  private readonly benchWorkspaceOf: (benchId: string) => string | null;

  constructor(props: z.input<typeof inMemoryTaskInsertionsPropsSchema>) {
    const parsed = inMemoryTaskInsertionsPropsSchema.parse(props);
    this.stored = parsed.stored;
    this.threads = parsed.threads;
    this.benchWorkspaceOf = parsed.benchWorkspaceOf;
  }

  async insert(task: NewTask): Promise<Task> {
    const thread = this.threads.get(task.threadId);
    if (thread?.workspaceId !== task.workspaceId) {
      throw new TaskOwnershipError({ subject: 'thread' });
    }
    this.requireBench(task);
    this.requireNoOpenPreparation(task);

    if (thread.status === 'answered') {
      thread.status = 'open';
      thread.updatedAt = task.queuedAt;
      thread.answeredAt = null;
    }
    const created: Task = {
      ...structuredClone(task),
      authorUserId: task.authorUserId ?? task.ownerUserId,
      slotWeight: task.slotWeight ?? 1,
      mission: task.mission ?? null,
      preparationObjectiveId: task.preparationObjectiveId ?? null,
      claudeTokenPinId: task.claudeTokenPinId ?? null,
      network: task.network ?? 'internet',
      id: randomUUID(),
      ...TaskLeases.unclaimed(),
    };
    this.stored.set(created.id, created);
    return structuredClone(created);
  }

  async insertInNewThread(props: NewThreadTask): Promise<StartedThreadTask> {
    this.requireBench(props.task);
    this.requireNoOpenPreparation(props.task);

    const thread = await new InMemoryResearchThreads({
      stored: this.threads,
      tasks: this.stored,
    }).insert({
      thread: { ...props.thread, workspaceId: props.task.workspaceId },
      now: props.task.queuedAt,
    });
    return {
      thread,
      task: await this.insert({ ...props.task, threadId: thread.id }),
    };
  }

  private requireNoOpenPreparation(
    task: Pick<NewTask, 'preparationObjectiveId' | 'workspaceId'>,
  ): void {
    const open = [...this.stored.values()].find(
      (stored) =>
        stored.workspaceId === task.workspaceId &&
        stored.preparationObjectiveId !== null &&
        stored.preparationObjectiveId === task.preparationObjectiveId &&
        openTaskStates.some((state) => state === stored.state),
    );
    if (open !== undefined) {
      throw new PreparationChatAlreadyOpenError({
        threadId: open.threadId,
        taskId: open.id,
      });
    }
  }

  private requireBench(task: Pick<NewTask, 'benchId' | 'workspaceId'>): void {
    if (
      task.benchId !== null &&
      this.benchWorkspaceOf(task.benchId) !== task.workspaceId
    ) {
      throw new TaskOwnershipError({ subject: 'bench' });
    }
  }
}
