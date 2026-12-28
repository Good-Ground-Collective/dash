import { z } from 'zod';

import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type { AgentQuestionStatus } from '#src/questions/definitions/agent-question-status/agent-question-status.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

const sessionTaskQuestionsPropsSchema = z.object({
  questions:
    z.custom<
      Pick<AgentQuestionRepository, 'listOpenForSession' | 'listForSession'>
    >(),
});

/** A question the agent of a chat asked and nobody has answered. */
export interface TaskOpenQuestion {
  questionId: string;
  needsYouItemId: string | null;
}

/**
 * A question the agent of a chat asked, with how it ended.
 */
export interface TaskQuestion {
  questionId: string;
  needsYouItemId: string | null;
  askedAt: Date;
  status: AgentQuestionStatus;
  /**
   * The header of the first question of the ask.
   */
  header: string;
  /**
   * What the first question of the ask says, as markdown.
   */
  text: string;
  closedAt: Date | null;
  /**
   * What was chosen, one entry per question, or `null` when nobody's answer is known.
   */
  answer: { selected: string[]; other?: string | undefined }[] | null;
}

export interface TaskQuestions {
  /** The open questions asked by the bench and session the task runs under, newest first. A task with no session yet, or no bench, has none. */
  openFor(task: Task): Promise<TaskOpenQuestion[]>;
  /**
   * Every question asked by that bench and session, open or closed, oldest first. A task with no
   * session yet, or no bench, has none.
   */
  allFor(task: Task): Promise<TaskQuestion[]>;
}

/**
 * Links a chat to its questions by the bench account and the harness session, the same pair the
 * task's own end closes the questions by.
 */
export class SessionTaskQuestions implements TaskQuestions {
  private readonly questions: Pick<
    AgentQuestionRepository,
    'listOpenForSession' | 'listForSession'
  >;

  constructor(props: z.input<typeof sessionTaskQuestionsPropsSchema>) {
    this.questions = sessionTaskQuestionsPropsSchema.parse(props).questions;
  }

  async openFor(task: Task): Promise<TaskOpenQuestion[]> {
    if (task.sessionId === null || task.benchId === null) {
      return [];
    }
    const open = await this.questions.listOpenForSession({
      workspaceId: task.workspaceId,
      principalId: task.benchId,
      sessionId: task.sessionId,
    });
    return open.map((question) => ({
      questionId: question.id,
      needsYouItemId: question.needsYouItemId,
    }));
  }

  async allFor(task: Task): Promise<TaskQuestion[]> {
    if (task.sessionId === null || task.benchId === null) {
      return [];
    }
    const asked = await this.questions.listForSession({
      workspaceId: task.workspaceId,
      principalId: task.benchId,
      sessionId: task.sessionId,
    });
    return asked.map((question) => this.taskQuestionOf(question));
  }

  private taskQuestionOf(question: AgentQuestionRecord): TaskQuestion {
    const reply = question.answer?.payload;
    const answer =
      reply?.outcome === 'answered' && reply.answers.length > 0
        ? reply.answers.map(({ selected, other }) =>
            other === undefined ? { selected } : { selected, other },
          )
        : null;

    return {
      questionId: question.id,
      needsYouItemId: question.needsYouItemId,
      askedAt: question.openedAt,
      status: question.status,
      header: question.message.payload.questions[0]?.header ?? '',
      text: question.message.payload.questions[0]?.question ?? '',
      closedAt: question.closedAt,
      answer,
    };
  }
}
