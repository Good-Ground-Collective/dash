import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

const sessionTaskQuestionsPropsSchema = z.object({
  questions: z.custom<Pick<AgentQuestionRepository, 'listOpenForSession'>>(),
});

/** A question the agent of a chat asked and nobody has answered. */
export interface TaskOpenQuestion {
  questionId: string;
  needsYouItemId: string | null;
}

export interface TaskQuestions {
  /** The open questions asked by the bench and session the task runs under, newest first. A task with no session yet, or no bench, has none. */
  openFor(task: Task): Promise<TaskOpenQuestion[]>;
}

/** Links a chat to its questions by the bench account and the harness session, the same pair the task's own end closes the questions by. */
export class SessionTaskQuestions implements TaskQuestions {
  private readonly questions: Pick<
    AgentQuestionRepository,
    'listOpenForSession'
  >;

  constructor(props: z.input<typeof sessionTaskQuestionsPropsSchema>) {
    this.questions = sessionTaskQuestionsPropsSchema.parse(props).questions;
  }

  async openFor(task: Task): Promise<TaskOpenQuestion[]> {
    if (task.sessionId === null || task.benchId === null) {
      return [];
    }
    const open = await this.questions.listOpenForSession({
      principalId: task.benchId,
      sessionId: task.sessionId,
    });
    return open.map((question) => ({
      questionId: question.id,
      needsYouItemId: question.needsYouItemId,
    }));
  }
}
