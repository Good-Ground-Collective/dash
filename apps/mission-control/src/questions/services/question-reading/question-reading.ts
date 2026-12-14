import { z } from 'zod';

import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type { QuestionRead } from '#src/questions/contracts/question-read/question-read.ts';
import { QuestionNotFoundError } from '#src/questions/errors.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

const ownerQuestionReadingPropsSchema = z.object({
  questions: z.custom<Pick<AgentQuestionRepository, 'find'>>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
});

export interface QuestionReading {
  /** One question the person's agents asked, in whatever state it is in. Rejects with `QuestionNotFoundError` for a question that does not exist and for one that is not the person's, so the answer never reveals another person's question. */
  read(props: { questionId: string; userId: string }): Promise<QuestionRead>;
}

export class OwnerQuestionReading implements QuestionReading {
  private readonly questions: Pick<AgentQuestionRepository, 'find'>;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;

  constructor(props: z.input<typeof ownerQuestionReadingPropsSchema>) {
    const parsed = ownerQuestionReadingPropsSchema.parse(props);
    this.questions = parsed.questions;
    this.principals = parsed.principals;
  }

  async read(props: {
    questionId: string;
    userId: string;
  }): Promise<QuestionRead> {
    const question = await this.questions.find(props.questionId);
    if (question === null) {
      throw new QuestionNotFoundError();
    }

    const principal = await this.principals.find({ id: question.principalId });
    if (principal?.ownerUserId !== props.userId) {
      throw new QuestionNotFoundError();
    }

    return OwnerQuestionReading.readOf(question);
  }

  private static readOf(question: AgentQuestionRecord): QuestionRead {
    const read: QuestionRead = {
      status: question.status,
      outcome: OwnerQuestionReading.outcomeOf(question),
      answeredIn: question.answeredIn,
      answeredAt: question.answeredAt?.toISOString() ?? null,
      closedAt: question.closedAt?.toISOString() ?? null,
    };
    if (question.answer !== null) {
      read.answers = question.answer.payload.answers;
    }
    return read;
  }

  private static outcomeOf(
    question: AgentQuestionRecord,
  ): QuestionRead['outcome'] {
    if (question.status === 'open') return null;
    if (question.status === 'delivered') return 'answered';
    return question.status;
  }
}
