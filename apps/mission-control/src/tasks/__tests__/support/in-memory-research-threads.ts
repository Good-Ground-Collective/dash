import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type {
  NewResearchThread,
  ResearchThread,
  Task,
} from '#src/tasks/contracts/task.ts';
import type { ThreadPlace } from '#src/tasks/contracts/task-operations.ts';
import type { ThreadStatus } from '#src/tasks/definitions/task-states/task-states.ts';
import type { ResearchThreadRepository } from '#src/tasks/repositories/research-threads/research-thread-repository.ts';

const inMemoryResearchThreadsPropsSchema = z.object({
  stored: z.custom<Map<string, ResearchThread>>(
    (value) => value instanceof Map,
  ),
  tasks: z.custom<Map<string, Task>>((value) => value instanceof Map),
});

/** Research threads held in memory, with the same rules as the Postgres repository. */
export class InMemoryResearchThreads implements ResearchThreadRepository {
  private readonly stored: Map<string, ResearchThread>;
  private readonly tasks: Map<string, Task>;

  constructor(props: z.input<typeof inMemoryResearchThreadsPropsSchema>) {
    const parsed = inMemoryResearchThreadsPropsSchema.parse(props);
    this.stored = parsed.stored;
    this.tasks = parsed.tasks;
  }

  async insert(props: {
    thread: NewResearchThread;
    now: Date;
  }): Promise<ResearchThread> {
    const created: ResearchThread = {
      ...props.thread,
      id: randomUUID(),
      status: 'open',
      createdAt: props.now,
      updatedAt: props.now,
      answeredAt: null,
    };
    this.stored.set(created.id, created);
    return structuredClone(created);
  }

  async find(props: {
    workspaceId: string;
    threadId: string;
  }): Promise<ResearchThread | null> {
    const found = this.stored.get(props.threadId);
    return found?.workspaceId === props.workspaceId
      ? structuredClone(found)
      : null;
  }

  async list(props: {
    workspaceId: string;
    status?: ThreadStatus | undefined;
  }): Promise<ResearchThread[]> {
    return [...this.stored.values()]
      .filter(
        (thread) =>
          thread.workspaceId === props.workspaceId &&
          (props.status === undefined || thread.status === props.status),
      )
      .sort(
        (left, right) =>
          right.updatedAt.getTime() - left.updatedAt.getTime() ||
          right.id.localeCompare(left.id),
      )
      .map((thread) => structuredClone(thread));
  }

  async listForObjective(props: {
    workspaceId: string;
    scopeId: string;
  }): Promise<ResearchThread[]> {
    return [...this.stored.values()]
      .filter(
        (thread) =>
          thread.workspaceId === props.workspaceId &&
          thread.scopeId === props.scopeId &&
          !this.holdsMission(thread.id),
      )
      .sort(
        (left, right) => right.createdAt.getTime() - left.createdAt.getTime(),
      )
      .map((thread) => structuredClone(thread));
  }

  async setStatus(props: {
    workspaceId: string;
    threadId: string;
    status: ThreadStatus;
    now: Date;
  }): Promise<ResearchThread | null> {
    const found = this.stored.get(props.threadId);
    if (found?.workspaceId !== props.workspaceId) {
      return null;
    }
    found.status = props.status;
    found.updatedAt = props.now;
    found.answeredAt = props.status === 'answered' ? props.now : null;
    return structuredClone(found);
  }

  async touch(props: ThreadPlace & { now: Date }): Promise<void> {
    const found = this.stored.get(props.threadId);
    if (found?.workspaceId === props.workspaceId) {
      found.updatedAt = props.now;
    }
  }

  private holdsMission(threadId: string): boolean {
    return [...this.tasks.values()].some(
      (task) => task.threadId === threadId && task.mission !== null,
    );
  }
}
