import { z } from 'zod';

import type { NewTask, Task } from '#src/tasks/contracts/task.ts';
import type { ThreadPlace } from '#src/tasks/contracts/task-operations.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';

const threadTaskAgentSuccessionPropsSchema = z.object({
  tasks: z.custom<Pick<TaskRepository, 'latestForThreads'>>(),
});

/** What the next task of a thread takes over: who it runs as, and on a retry what it prepares. An `agentId` of `undefined` asks for nothing, so the work keeps its agent; `null` asks for the owner. */
export interface TaskAgentSuccession {
  /** The agent asked for, else that of the thread's most recently queued task, in any state. */
  forFollowUp(
    props: ThreadPlace & { agentId: string | null | undefined },
  ): Promise<string | null>;
  /** The agent asked for, else the retried task's. The task's bench is kept only when nothing was asked for. Its objective is kept only while the retry runs as an agent, because only an agent prepares an objective. */
  forRetry(props: {
    failed: Task;
    agentId?: string | null | undefined;
  }): RetrySuccession;
}

/** What a retry takes over from the task it retries. */
export type RetrySuccession = Pick<NewTask, 'preparationObjectiveId'> & {
  agentId: string | null;
  previousBenchId: string | null;
};

export class ThreadTaskAgentSuccession implements TaskAgentSuccession {
  private readonly tasks: Pick<TaskRepository, 'latestForThreads'>;

  constructor(props: z.input<typeof threadTaskAgentSuccessionPropsSchema>) {
    this.tasks = threadTaskAgentSuccessionPropsSchema.parse(props).tasks;
  }

  async forFollowUp(
    props: ThreadPlace & { agentId: string | null | undefined },
  ): Promise<string | null> {
    if (props.agentId !== undefined) {
      return props.agentId;
    }
    const latest = await this.tasks.latestForThreads({
      workspaceId: props.workspaceId,
      threadIds: [props.threadId],
    });
    return latest.get(props.threadId)?.agentId ?? null;
  }

  forRetry(props: {
    failed: Task;
    agentId?: string | null | undefined;
  }): RetrySuccession {
    const { failed, agentId } = props;
    const runsAs =
      agentId === undefined
        ? { agentId: failed.agentId, previousBenchId: failed.benchId }
        : { agentId, previousBenchId: null };
    return runsAs.agentId === null
      ? runsAs
      : {
          ...runsAs,
          preparationObjectiveId: failed.preparationObjectiveId ?? undefined,
        };
  }
}
