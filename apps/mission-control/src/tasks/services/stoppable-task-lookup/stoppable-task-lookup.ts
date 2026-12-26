import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import type { SignedInViewer } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const repositoryStoppableTaskLookupPropsSchema = z.object({
  tasks: z.custom<Pick<TaskRepository, 'find' | 'findStartedBy'>>(),
});

export interface StoppableTaskLookup {
  /**
   * The task the person may cancel, interrupt or stop: one they started, in whichever workspace it
   * is and with or without an active one, else any task of their active workspace. `null` for any
   * other.
   */
  find(props: SignedInViewer & { taskId: string }): Promise<Task | null>;
}

export class RepositoryStoppableTaskLookup implements StoppableTaskLookup {
  private readonly tasks: Pick<TaskRepository, 'find' | 'findStartedBy'>;

  constructor(props: z.input<typeof repositoryStoppableTaskLookupPropsSchema>) {
    this.tasks = repositoryStoppableTaskLookupPropsSchema.parse(props).tasks;
  }

  async find(props: SignedInViewer & { taskId: string }): Promise<Task | null> {
    const { userId, workspaceId, taskId } = props;
    const own = await this.tasks.findStartedBy({ ownerUserId: userId, taskId });
    if (own !== null || workspaceId === null) {
      return own;
    }
    return this.tasks.find({ workspaceId, taskId });
  }
}
