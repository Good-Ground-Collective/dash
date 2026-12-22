import { z } from 'zod';

import type { ResearchThread, Task } from '#src/tasks/contracts/task.ts';
import type { ThreadStatus } from '#src/tasks/definitions/task-states/task-states.ts';
import { ThreadNotFoundError } from '#src/tasks/errors.ts';
import type { ResearchThreadRepository } from '#src/tasks/repositories/research-threads/research-thread-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';

const ownedTaskThreadsPropsSchema = z.object({
  threads:
    z.custom<
      Pick<ResearchThreadRepository, 'find' | 'list' | 'listForObjective'>
    >(),
  tasks: z.custom<Pick<TaskRepository, 'listForThread' | 'latestForThreads'>>(),
});

export interface OwnedTaskThreads {
  /** The person's threads, most recently updated first, each with its latest task. */
  list(props: {
    ownerUserId: string;
    status?: ThreadStatus | undefined;
  }): Promise<{ thread: ResearchThread; latestTask: Task | null }[]>;
  /** The person's threads linked to the objective, newest first, each with its latest task. Another person's threads never appear, and an objective with none lists none. */
  listForObjective(props: {
    ownerUserId: string;
    objectiveId: string;
  }): Promise<{ thread: ResearchThread; latestTask: Task | null }[]>;
  /** The person's thread with its tasks, oldest first. Rejects with `ThreadNotFoundError` for a thread that is not the person's. */
  detail(props: {
    ownerUserId: string;
    threadId: string;
  }): Promise<{ thread: ResearchThread; tasks: Task[] }>;
}

/** What a person reads of their research threads. Every read is scoped to the person: another person's thread is "not found". */
export class RepositoryOwnedTaskThreads implements OwnedTaskThreads {
  private readonly threads: Pick<
    ResearchThreadRepository,
    'find' | 'list' | 'listForObjective'
  >;
  private readonly tasks: Pick<
    TaskRepository,
    'listForThread' | 'latestForThreads'
  >;

  constructor(props: z.input<typeof ownedTaskThreadsPropsSchema>) {
    const parsed = ownedTaskThreadsPropsSchema.parse(props);
    this.threads = parsed.threads;
    this.tasks = parsed.tasks;
  }

  async list(props: {
    ownerUserId: string;
    status?: ThreadStatus | undefined;
  }): Promise<{ thread: ResearchThread; latestTask: Task | null }[]> {
    const threads = await this.threads.list(props.ownerUserId, props.status);
    return this.withLatestTasks(threads);
  }

  async listForObjective(props: {
    ownerUserId: string;
    objectiveId: string;
  }): Promise<{ thread: ResearchThread; latestTask: Task | null }[]> {
    const threads = await this.threads.listForObjective(
      props.ownerUserId,
      props.objectiveId,
    );
    return this.withLatestTasks(threads);
  }

  async detail(props: {
    ownerUserId: string;
    threadId: string;
  }): Promise<{ thread: ResearchThread; tasks: Task[] }> {
    const thread = await this.threads.find(props.ownerUserId, props.threadId);
    if (thread === null) {
      throw new ThreadNotFoundError({ threadId: props.threadId });
    }
    return { thread, tasks: await this.tasks.listForThread(thread.id) };
  }

  private async withLatestTasks(
    threads: ResearchThread[],
  ): Promise<{ thread: ResearchThread; latestTask: Task | null }[]> {
    const latest = await this.tasks.latestForThreads(
      threads.map((thread) => thread.id),
    );
    return threads.map((thread) => ({
      thread,
      latestTask: latest.get(thread.id) ?? null,
    }));
  }
}
