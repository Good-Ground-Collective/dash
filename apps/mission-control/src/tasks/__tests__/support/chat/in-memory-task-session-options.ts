import { z } from 'zod';

import type { SessionOptions } from '#src/tasks/contracts/session-options/session-options.ts';
import type { ChatSessionOptionsView } from '#src/tasks/contracts/task-chat-routes.ts';
import type { TaskSessionOptionsRepository } from '#src/tasks/repositories/task-session-options/task-session-options-repository.ts';

const inMemoryTaskSessionOptionsPropsSchema = z.object({
  stored: z
    .custom<
      Map<string, { workspaceId: string; report: ChatSessionOptionsView }>
    >((value) => value instanceof Map)
    .default(() => new Map()),
});

/** The session option reports in memory, one for each task. */
export class InMemoryTaskSessionOptions implements TaskSessionOptionsRepository {
  private readonly stored: Map<
    string,
    { workspaceId: string; report: ChatSessionOptionsView }
  >;

  constructor(
    props: z.input<typeof inMemoryTaskSessionOptionsPropsSchema> = {},
  ) {
    this.stored = inMemoryTaskSessionOptionsPropsSchema.parse(props).stored;
  }

  async store(props: {
    workspaceId: string;
    taskId: string;
    options: SessionOptions;
    now: Date;
  }): Promise<void> {
    this.stored.set(props.taskId, {
      workspaceId: props.workspaceId,
      report: structuredClone({
        ...props.options,
        reportedAt: props.now.toISOString(),
      }),
    });
  }

  async find(props: {
    workspaceId: string;
    taskId: string;
  }): Promise<ChatSessionOptionsView | null> {
    const row = this.stored.get(props.taskId);
    return row?.workspaceId === props.workspaceId ? row.report : null;
  }
}
