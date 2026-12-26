import { z } from 'zod';

import type { PersonName } from '#src/auth/contracts/person-name.ts';
import type { PersonNames } from '#src/auth/repositories/person-names/person-names.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type { QuestionRead } from '#src/questions/contracts/question-read/question-read.ts';
import { QuestionClosedStates } from '#src/questions/contracts/question-closed-states/question-closed-states.ts';
import { QuestionNotFoundError } from '#src/questions/errors.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

const workspaceQuestionReadingPropsSchema = z.object({
  questions: z.custom<Pick<AgentQuestionRepository, 'findInWorkspace'>>(),
  people: z.custom<PersonNames>(),
});

export interface QuestionReading {
  /** One question an agent of the workspace asked, in whatever state it is in. Rejects with `QuestionNotFoundError` for a question that does not exist and for one of another workspace, so the answer never reveals another workspace's question. */
  read(props: {
    questionId: string;
    workspaceId: string;
  }): Promise<QuestionRead>;
}

export class WorkspaceQuestionReading implements QuestionReading {
  private readonly questions: Pick<AgentQuestionRepository, 'findInWorkspace'>;
  private readonly people: PersonNames;

  constructor(props: z.input<typeof workspaceQuestionReadingPropsSchema>) {
    const parsed = workspaceQuestionReadingPropsSchema.parse(props);
    this.questions = parsed.questions;
    this.people = parsed.people;
  }

  async read(props: {
    questionId: string;
    workspaceId: string;
  }): Promise<QuestionRead> {
    const question = await this.questions.findInWorkspace({
      id: props.questionId,
      workspaceId: props.workspaceId,
    });
    if (question === null) {
      throw new QuestionNotFoundError();
    }

    return WorkspaceQuestionReading.readOf({
      question,
      answeredBy: await this.answererOf(question),
    });
  }

  private async answererOf(
    question: AgentQuestionRecord,
  ): Promise<PersonName | null> {
    const { answeredByUserId } = question;
    if (answeredByUserId === null) {
      return null;
    }

    const named = await this.people.named([answeredByUserId]);
    return named.get(answeredByUserId) ?? null;
  }

  private static readOf(props: {
    question: AgentQuestionRecord;
    answeredBy: PersonName | null;
  }): QuestionRead {
    const { question, answeredBy } = props;
    const closed =
      question.status === 'open' ? null : QuestionClosedStates.of(question);
    const read: QuestionRead = {
      status: question.status,
      outcome: closed?.outcome ?? null,
      answeredIn: question.answeredIn,
      answeredBy,
      answeredAt: question.answeredAt?.toISOString() ?? null,
      closedAt: question.closedAt?.toISOString() ?? null,
    };
    if (closed?.answers !== undefined) {
      read.answers = closed.answers;
    }
    return read;
  }
}
