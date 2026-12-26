import { z } from 'zod';

import type { PersonName } from '#src/auth/contracts/person-name.ts';
import type { PersonNames } from '#src/auth/repositories/person-names/person-names.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type { QuestionRead } from '#src/questions/contracts/question-read/question-read.ts';
import { QuestionClosedStates } from '#src/questions/contracts/question-closed-states/question-closed-states.ts';
import { QuestionNotFoundError } from '#src/questions/errors.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import type { QuestionAnswerers } from '#src/questions/services/question-answerers/question-answerers.ts';

const workspaceQuestionReadingPropsSchema = z.object({
  questions: z.custom<Pick<AgentQuestionRepository, 'findInWorkspace'>>(),
  people: z.custom<PersonNames>(),
  answerers: z.custom<QuestionAnswerers>(),
});

export interface QuestionReading {
  /** One question an agent of the workspace asked, in whatever state it is in, with whether `userId`, a member of the workspace, may answer it. Rejects with `QuestionNotFoundError` for a question that does not exist and for one of another workspace, so the answer never reveals another workspace's question. */
  read(props: {
    questionId: string;
    userId: string;
    workspaceId: string;
  }): Promise<QuestionRead>;
}

export class WorkspaceQuestionReading implements QuestionReading {
  private readonly questions: Pick<AgentQuestionRepository, 'findInWorkspace'>;
  private readonly people: PersonNames;
  private readonly answerers: QuestionAnswerers;

  constructor(props: z.input<typeof workspaceQuestionReadingPropsSchema>) {
    const parsed = workspaceQuestionReadingPropsSchema.parse(props);
    this.questions = parsed.questions;
    this.people = parsed.people;
    this.answerers = parsed.answerers;
  }

  async read(props: {
    questionId: string;
    userId: string;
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
      mayAnswer: await this.answerers.mayAnswer({
        userId: props.userId,
        workspaceId: props.workspaceId,
        principalId: question.principalId,
        sessionId: question.sessionId,
        asksPermission: question.message.payload.permission !== undefined,
      }),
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
    mayAnswer: boolean;
  }): QuestionRead {
    const { question, answeredBy, mayAnswer } = props;
    const closed =
      question.status === 'open' ? null : QuestionClosedStates.of(question);
    const read: QuestionRead = {
      status: question.status,
      outcome: closed?.outcome ?? null,
      answeredIn: question.answeredIn,
      answeredBy,
      mayAnswer,
      answeredAt: question.answeredAt?.toISOString() ?? null,
      closedAt: question.closedAt?.toISOString() ?? null,
    };
    if (closed?.answers !== undefined) {
      read.answers = closed.answers;
    }
    return read;
  }
}
