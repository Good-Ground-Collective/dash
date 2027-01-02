import { z } from 'zod';

import { TaskLeases } from '#src/tasks/__tests__/support/task-leases.ts';
import type {
  ChatSessionOptionsView,
  SessionOptions,
} from '#src/tasks/contracts/session-options/session-options.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { TaskSessionOptionsRepository } from '#src/tasks/repositories/task-session-options/task-session-options-repository.ts';

/** One task's report, as the in-memory store holds it. */
export interface StoredSessionOptions {
  workspaceId: string;
  report: ChatSessionOptionsView;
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
      report: structuredClone({
        ...props.options,
        reportedAt: props.now.toISOString(),
      }),
    });
    return true;
  }

  async find(props: {
    workspaceId: string;
    taskId: string;
  }): Promise<ChatSessionOptionsView | null> {
    const row = this.stored.get(props.taskId);
    return row?.workspaceId === props.workspaceId ? row.report : null;
  }
}
