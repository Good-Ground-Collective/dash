import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type {
  NewResearchThread,
  ResearchThread,
  Task,
} from '#src/tasks/contracts/task.ts';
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

  async find(
    ownerUserId: string,
    threadId: string,
  ): Promise<ResearchThread | null> {
    const found = this.stored.get(threadId);
    return found?.ownerUserId === ownerUserId ? structuredClone(found) : null;
  }

  async list(
    ownerUserId: string,
    status?: ThreadStatus,
  ): Promise<ResearchThread[]> {
    return [...this.stored.values()]
      .filter(
        (thread) =>
          thread.ownerUserId === ownerUserId &&
          (status === undefined || thread.status === status),
      )
      .sort(
        (left, right) => right.updatedAt.getTime() - left.updatedAt.getTime(),
      )
      .map((thread) => structuredClone(thread));
  }

  async listForObjective(
    ownerUserId: string,
    scopeId: string,
  ): Promise<ResearchThread[]> {
    return [...this.stored.values()]
      .filter(
        (thread) =>
          thread.ownerUserId === ownerUserId &&
          thread.scopeId === scopeId &&
          !this.holdsMission(thread.id),
      )
      .sort(
        (left, right) => right.createdAt.getTime() - left.createdAt.getTime(),
      )
      .map((thread) => structuredClone(thread));
  }

  async setStatus(props: {
    ownerUserId: string;
    threadId: string;
    status: ThreadStatus;
    now: Date;
  }): Promise<ResearchThread | null> {
    const found = this.stored.get(props.threadId);
    if (found?.ownerUserId !== props.ownerUserId) {
      return null;
    }
    found.status = props.status;
    found.updatedAt = props.now;
    found.answeredAt = props.status === 'answered' ? props.now : null;
    return structuredClone(found);
  }

  async touch(props: { threadId: string; now: Date }): Promise<void> {
    const found = this.stored.get(props.threadId);
    if (found !== undefined) {
      found.updatedAt = props.now;
    }
  }

  private holdsMission(threadId: string): boolean {
    return [...this.tasks.values()].some(
      (task) => task.threadId === threadId && task.mission !== null,
    );
  }
}
