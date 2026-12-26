import { z } from 'zod';

import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { SessionStarters } from '#src/questions/repositories/session-starters/session-starters.ts';

const ownerOrStarterQuestionAnswerersPropsSchema = z.object({
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  starters: z.custom<SessionStarters>(),
});

export interface QuestionAnswerers {
  /** Whether the person may answer the question the account's session asked. `userId` must already be known to be a member of `workspaceId`. Anyone of the workspace may answer a question, and a permission ask only the account's owner and whoever started the session's work. */
  mayAnswer(props: {
    userId: string;
    workspaceId: string;
    principalId: string;
    sessionId: string;
    asksPermission: boolean;
  }): Promise<boolean>;
}

export class OwnerOrStarterQuestionAnswerers implements QuestionAnswerers {
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly starters: SessionStarters;

  constructor(
    props: z.input<typeof ownerOrStarterQuestionAnswerersPropsSchema>,
  ) {
    const parsed = ownerOrStarterQuestionAnswerersPropsSchema.parse(props);
    this.principals = parsed.principals;
    this.starters = parsed.starters;
  }

  async mayAnswer(props: {
    userId: string;
    workspaceId: string;
    principalId: string;
    sessionId: string;
    asksPermission: boolean;
  }): Promise<boolean> {
    if (!props.asksPermission) {
      return true;
    }
    const account = await this.principals.find({ id: props.principalId });
    if (account === null || account.workspaceId !== props.workspaceId) {
      return false;
    }
    if (account.ownerUserId === props.userId) {
      return true;
    }
    return (await this.starters.starterOf(props)) === props.userId;
  }
}
