import { z } from 'zod';

import type { SessionQuestions } from '#src/agents/services/session-questions/session-questions.ts';
import type { ResearchThread, Task } from '#src/tasks/contracts/task.ts';
import type { TaskChangeListener } from '#src/tasks/services/task-changes/task-changes.ts';

const taskQuestionCloserPropsSchema = z.object({
  questions: z.custom<SessionQuestions>(),
});

/** Closes the permission prompts a task left open in Needs you when it ends, so the owner never answers a question nobody is waiting for. */
export class TaskQuestionCloser implements TaskChangeListener {
  private readonly questions: SessionQuestions;

  constructor(props: z.input<typeof taskQuestionCloserPropsSchema>) {
    this.questions = taskQuestionCloserPropsSchema.parse(props).questions;
  }

  async changed(_task: Task, _thread: ResearchThread): Promise<void> {
    return;
  }

  async ended(task: Task): Promise<void> {
    if (task.sessionId === null || task.benchId === null) {
      return;
    }

    const cancelled = await this.questions.cancel({
      principalId: task.benchId,
      sessionId: task.sessionId,
      transaction: null,
    });
    this.questions.announce({ ownerUserId: task.ownerUserId, cancelled });
  }
}
