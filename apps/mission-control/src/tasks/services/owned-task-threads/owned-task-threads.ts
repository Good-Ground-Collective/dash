import { z } from 'zod';

import type { ResearchThread, Task } from '#src/tasks/contracts/task.ts';
import type { ThreadStatus } from '#src/tasks/definitions/task-states/task-states.ts';
import type { TaskRequester } from '#src/tasks/contracts/task-requester.ts';
import { ThreadNotFoundError } from '#src/tasks/errors.ts';
import type { ResearchThreadRepository } from '#src/tasks/repositories/research-threads/research-thread-repository.ts';
import { StartedWork } from '#src/tasks/services/started-work/started-work.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';

const ownedTaskThreadsPropsSchema = z.object({
  threads:
    z.custom<
      Pick<ResearchThreadRepository, 'find' | 'list' | 'listForObjective'>
    >(),
  tasks: z.custom<Pick<TaskRepository, 'listForThread' | 'latestForThreads'>>(),
});

export interface OwnedTaskThreads {
  /** The person's threads in the workspace, most recently updated first, each with its latest task. */
  list(
    props: TaskRequester & { status?: ThreadStatus | undefined },
  ): Promise<{ thread: ResearchThread; latestTask: Task | null }[]>;
  /** The person's threads in the workspace linked to the objective, newest first, each with its latest task. Another person's threads never appear, and an objective with none lists none. */
  listForObjective(
    props: TaskRequester & { objectiveId: string },
  ): Promise<{ thread: ResearchThread; latestTask: Task | null }[]>;
  /** The person's thread with its tasks, oldest first. Rejects with `ThreadNotFoundError` for a thread that is not the person's in the workspace. */
  detail(
    props: TaskRequester & { threadId: string },
  ): Promise<{ thread: ResearchThread; tasks: Task[] }>;
}

/** What a person reads of their research threads. Every read is scoped to the workspace and the person: another one's thread is "not found". */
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

  async list(
    props: TaskRequester & { status?: ThreadStatus | undefined },
  ): Promise<{ thread: ResearchThread; latestTask: Task | null }[]> {
    const threads = await this.threads.list({
      workspaceId: props.workspaceId,
      status: props.status,
    });
    return this.withLatestTasks(StartedWork.allBy(props.ownerUserId, threads));
  }

  async listForObjective(
    props: TaskRequester & { objectiveId: string },
  ): Promise<{ thread: ResearchThread; latestTask: Task | null }[]> {
    const threads = await this.threads.listForObjective({
      workspaceId: props.workspaceId,
      scopeId: props.objectiveId,
    });
    return this.withLatestTasks(StartedWork.allBy(props.ownerUserId, threads));
  }

  async detail(
    props: TaskRequester & { threadId: string },
  ): Promise<{ thread: ResearchThread; tasks: Task[] }> {
    const thread = StartedWork.by(
      props.ownerUserId,
      await this.threads.find(props),
    );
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
