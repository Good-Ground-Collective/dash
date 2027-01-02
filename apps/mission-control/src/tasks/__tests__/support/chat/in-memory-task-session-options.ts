import { z } from 'zod';

import { TaskLeases } from '#src/tasks/__tests__/support/task-leases.ts';
import type {
  ChatModels,
  SessionOptions,
} from '#src/tasks/contracts/session-options/session-options.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { TaskSessionOptionsRepository } from '#src/tasks/repositories/task-session-options/task-session-options-repository.ts';

/** One task's report, as the in-memory store holds it. */
export interface StoredSessionOptions {
  workspaceId: string;
  report: SessionOptions & { reportedAt: Date };
}

const inMemoryTaskSessionOptionsPropsSchema = z.object({
  tasks: z.custom<Map<string, Task>>((value) => value instanceof Map),
  stored: z
    .custom<Map<string, StoredSessionOptions>>((value) => value instanceof Map)
    .default(() => new Map()),
});

/** The session option reports in memory, one for each task. */
export class InMemoryTaskSessionOptions implements TaskSessionOptionsRepository {
  private readonly tasks: Map<string, Task>;
  private readonly stored: Map<string, StoredSessionOptions>;

  constructor(props: z.input<typeof inMemoryTaskSessionOptionsPropsSchema>) {
    const parsed = inMemoryTaskSessionOptionsPropsSchema.parse(props);
    this.tasks = parsed.tasks;
    this.stored = parsed.stored;
  }

  async store(props: {
    workspaceId: string;
    taskId: string;
    claimId: string;
    options: SessionOptions;
    now: Date;
  }): Promise<boolean> {
    const task = this.tasks.get(props.taskId);
    if (
      task?.workspaceId !== props.workspaceId ||
      task.claimId !== props.claimId ||
      !TaskLeases.isHeld(task)
    ) {
      return false;
    }

    this.stored.set(props.taskId, {
      workspaceId: props.workspaceId,
      report: structuredClone({ ...props.options, reportedAt: props.now }),
    });
    return true;
  }

  async models(props: {
    workspaceId: string;
    taskId: string;
  }): Promise<ChatModels> {
    const [found] = this.reportsFor(props);

    return {
      models: found?.report.models ?? [],
      currentModel: found?.own ? found.report.currentModel : null,
    };
  }

  async commands(props: {
    workspaceId: string;
    taskId: string;
  }): Promise<SessionOptions['commands']> {
    const found = this.reportsFor(props).find(
      (candidate) => candidate.own || candidate.sameRepository,
    );

    return found?.report.commands ?? [];
  }

  /** The chat's own report and those of comparable chats, the one to prefer first. */
  private reportsFor(props: { workspaceId: string; taskId: string }) {
    const asking = this.tasks.get(props.taskId);
    if (asking?.workspaceId !== props.workspaceId) {
      return [];
    }

    return [...this.stored]
      .flatMap(([taskId, { report }]) => {
        const reporting = this.tasks.get(taskId);
        const own = taskId === asking.id;
        return reporting !== undefined &&
          (own || InMemoryTaskSessionOptions.isComparable(asking, reporting))
          ? [
              {
                own,
                sameRepository: reporting.repository === asking.repository,
                report,
              },
            ]
          : [];
      })
      .sort(
        (one, other) =>
          Number(other.own) - Number(one.own) ||
          Number(other.sameRepository) - Number(one.sameRepository) ||
          other.report.reportedAt.getTime() - one.report.reportedAt.getTime(),
      );
  }

  private static isComparable(asking: Task, reporting: Task): boolean {
    return (
      reporting.workspaceId === asking.workspaceId &&
      asking.benchId !== null &&
      reporting.benchId === asking.benchId &&
      reporting.agentId === asking.agentId &&
      (asking.agentId !== null || reporting.ownerUserId === asking.ownerUserId)
    );
  }
}
