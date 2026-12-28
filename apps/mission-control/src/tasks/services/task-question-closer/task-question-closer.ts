import { z } from 'zod';

import type { SessionQuestions } from '#src/agents/services/session-questions/session-questions.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { TaskChangeListener } from '#src/tasks/services/task-changes/task-changes.ts';

const taskQuestionCloserPropsSchema = z.object({
  questions: z.custom<SessionQuestions>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
});

/**
 * Closes the permission prompts a task left open in Needs you when it ends, so nobody answers a
 * question nobody is waiting for. The prompts are in the Needs you of the person who paired the
 * bench, who need not be the one who started the task, so they are the one told.
 */
export class TaskQuestionCloser implements TaskChangeListener {
  private readonly questions: SessionQuestions;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;

  constructor(props: z.input<typeof taskQuestionCloserPropsSchema>) {
    const parsed = taskQuestionCloserPropsSchema.parse(props);
    this.questions = parsed.questions;
    this.principals = parsed.principals;
  }

  async changed(): Promise<void> {}

  async ended(task: Task): Promise<void> {
    if (task.sessionId === null || task.benchId === null) {
      return;
    }

    const cancelled = await this.questions.cancel({
      principalId: task.benchId,
      sessionId: task.sessionId,
      transaction: null,
      workspaceId: task.workspaceId,
    });

    const bench = await this.principals.find({ id: task.benchId });
    if (bench !== null) {
      this.questions.announce({
        ownerUserId: bench.ownerUserId,
        workspaceId: task.workspaceId,
        cancelled,
      });
    }
  }
}
