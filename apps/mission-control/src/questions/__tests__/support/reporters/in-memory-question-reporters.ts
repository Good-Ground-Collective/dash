import { z } from 'zod';

import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';

const inMemoryQuestionReportersPropsSchema = z.object({
  principals: z
    .custom<Pick<ServicePrincipalRepository, 'find'>>()
    .optional()
    .describe(
      'Where the workspace of a reporting account is read, for one not made known with `know`.',
    ),
});

export interface KnownReporter {
  workspaceId: string;
  name: string;
}

/** The accounts that ask questions, as their `service_profile` rows say for the Postgres repository. */
export class InMemoryQuestionReporters {
  private readonly known = new Map<string, KnownReporter>();
  private readonly principals:
    Pick<ServicePrincipalRepository, 'find'> | undefined;

  constructor(
    props: z.input<typeof inMemoryQuestionReportersPropsSchema> = {},
  ) {
    this.principals =
      inMemoryQuestionReportersPropsSchema.parse(props).principals;
  }

  /** The accounts made known, by principal id. */
  get all(): ReadonlyMap<string, KnownReporter> {
    return this.known;
  }

  know(props: { principalId: string } & KnownReporter): void {
    this.known.set(props.principalId, {
      workspaceId: props.workspaceId,
      name: props.name,
    });
  }

  /** `question` when the account that asked it is of `workspaceId`, else `null`. */
  async within(
    question: AgentQuestionRecord | undefined,
    workspaceId: string,
  ): Promise<AgentQuestionRecord | null> {
    if (question === undefined) {
      return null;
    }

    const reporter =
      this.known.get(question.principalId) ??
      (await this.principals?.find({ id: question.principalId }));
    return reporter?.workspaceId === workspaceId ? question : null;
  }
}
