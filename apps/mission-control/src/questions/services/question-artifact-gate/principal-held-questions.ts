import { z } from 'zod';

import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

const principalHeldQuestionsPropsSchema = z.object({
  questions: z.custom<Pick<AgentQuestionRepository, 'findForPrincipal'>>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
});

/** A principal's questions, for work that starts from the principal and reads in its workspace. */
export class PrincipalHeldQuestions {
  private readonly questions: Pick<AgentQuestionRepository, 'findForPrincipal'>;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;

  constructor(props: z.input<typeof principalHeldQuestionsPropsSchema>) {
    const parsed = principalHeldQuestionsPropsSchema.parse(props);
    this.questions = parsed.questions;
    this.principals = parsed.principals;
  }

  async workspaceOf(principalId: string): Promise<string | null> {
    const principal = await this.principals.find({ id: principalId });
    return principal?.workspaceId ?? null;
  }

  async find(props: {
    principalId: string;
    questionId: string;
  }): Promise<AgentQuestionRecord | null> {
    const workspaceId = await this.workspaceOf(props.principalId);
    return workspaceId === null
      ? null
      : this.questions.findForPrincipal(
          props.questionId,
          props.principalId,
          undefined,
          workspaceId,
        );
  }
}
