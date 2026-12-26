import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { QuestionDecisions } from '#src/memory/services/question-decisions/question-decisions.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type { MailboxAnswer } from '#src/questions/contracts/mailbox-batch.ts';

const storedTerminalAnswerDecisionsPropsSchema = z.object({
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  decisions: z.custom<QuestionDecisions>(),
});

/** Keeps what the owner chose in the terminal as decisions. */
export interface TerminalAnswerDecisions {
  /** Hands the answered question to `QuestionDecisions` as an answer given in the terminal, for the person who owns the reporting account. The answer is already stored and a copy of it answers `duplicate`, so a failure is logged and never raised. */
  keep(props: {
    principalId: string;
    question: AgentQuestionRecord;
    answer: MailboxAnswer;
  }): Promise<void>;
}

export class StoredTerminalAnswerDecisions implements TerminalAnswerDecisions {
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly decisions: QuestionDecisions;

  constructor(props: z.input<typeof storedTerminalAnswerDecisionsPropsSchema>) {
    const parsed = storedTerminalAnswerDecisionsPropsSchema.parse(props);
    this.principals = parsed.principals;
    this.decisions = parsed.decisions;
  }

  async keep(props: {
    principalId: string;
    question: AgentQuestionRecord;
    answer: MailboxAnswer;
  }): Promise<void> {
    try {
      const principal = await this.principals.find({ id: props.principalId });
      if (principal?.ownerUserId == null) {
        return;
      }

      await this.decisions.keepFromAnswer({
        questionId: props.question.id,
        message: props.question.message,
        answers: props.answer.payload.answers,
        workspaceId: principal.workspaceId,
        ownerUserId: principal.ownerUserId,
        answeredIn: 'terminal',
      });
    } catch (error) {
      DBOS.logger.warn(
        `Could not keep the decisions of a question answered in the terminal: ${String(error)}`,
      );
    }
  }
}
