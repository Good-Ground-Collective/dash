import type { AgentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { AgentReporterGuard } from '#src/agents/services/agent-reporter-guard/agent-reporter-guard.ts';
import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import type { AgentAnswerAckResult } from '#src/questions/contracts/agent-answer-handoff.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

const principalAgentAnswerHandoffPropsSchema = z.object({
  questions:
    z.custom<
      Pick<AgentQuestionRepository, 'claimAnswered' | 'markDelivered'>
    >(),
});

export interface AgentAnswerHandoff {
  /** The answers a person gave in Dash to the questions this caller's key reported, oldest first and at most 100. Nothing is marked, so an answer that is not acknowledged comes back on the next fetch. The caller check is the mailbox's: an agent key may fetch only as its own name. */
  fetch(props: {
    caller: AgentCaller;
    reporterName: string;
  }): Promise<AgentAnswer[]>;
  /** Moves the caller's answered questions among `questionIds` to `delivered`, and lists the rest as ignored. */
  acknowledge(props: {
    caller: AgentCaller;
    reporterName: string;
    questionIds: string[];
  }): Promise<AgentAnswerAckResult>;
}

/** Hands a forwarder only the answers to questions its own key reported, whatever name it reports as, so two benches that share a `reporterName` never see each other's answers. */
export class PrincipalAgentAnswerHandoff implements AgentAnswerHandoff {
  private readonly questions: Pick<
    AgentQuestionRepository,
    'claimAnswered' | 'markDelivered'
  >;

  constructor(props: z.input<typeof principalAgentAnswerHandoffPropsSchema>) {
    this.questions =
      principalAgentAnswerHandoffPropsSchema.parse(props).questions;
  }

  async fetch(props: {
    caller: AgentCaller;
    reporterName: string;
  }): Promise<AgentAnswer[]> {
    AgentReporterGuard.check(props);

    const claimed = await this.questions.claimAnswered(
      props.caller.principalId,
      props.caller.workspaceId,
    );
    return claimed.flatMap(({ answer }) => (answer === null ? [] : [answer]));
  }

  async acknowledge(props: {
    caller: AgentCaller;
    reporterName: string;
    questionIds: string[];
  }): Promise<AgentAnswerAckResult> {
    AgentReporterGuard.check(props);

    const result = await this.questions.markDelivered(
      props.caller.principalId,
      props.questionIds,
      props.caller.workspaceId,
    );
    return {
      delivered: result.delivered.map(({ id }) => id),
      ignoredIds: result.ignoredIds,
    };
  }
}
