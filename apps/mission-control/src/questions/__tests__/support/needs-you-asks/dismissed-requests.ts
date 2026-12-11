import { expect } from 'vitest';
import { z } from 'zod';

import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import type { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';

const dismissedRequestsPropsSchema = z.object({
  served: z.custom<QuestionsHarness>(),
});

/** Requests the person dismissed while their agent still waits, set up through a harness. */
export class DismissedRequests {
  private readonly served: QuestionsHarness;

  constructor(props: z.input<typeof dismissedRequestsPropsSchema>) {
    this.served = dismissedRequestsPropsSchema.parse(props).served;
  }

  /** Dismisses the only open Needs you item and returns its id. */
  async dismissOpened(): Promise<string> {
    const [opened] = await this.served.openNeedsYou();
    await this.served.dismissNeedsYou({ id: opened?.id ?? '' });
    return opened?.id ?? '';
  }

  /** The session's own request, opened by a question heartbeat and dismissed. */
  async ofSession(): Promise<string> {
    await this.served.heartbeatAsBench({
      sessionId: AgentQuestionFixtures.SESSION,
      status: 'question',
      question: { text: 'Allow rm -rf?' },
    });
    const id = await this.dismissOpened();
    expect(await this.served.openNeedsYou()).toEqual([]);
    return id;
  }

  /** The request of the subagent `agentId` under an active session, opened by its question heartbeat and dismissed. */
  async ofSubagent(props: { agentId: string }): Promise<string> {
    await this.served.heartbeatAsBench({
      sessionId: AgentQuestionFixtures.SESSION,
    });
    await this.served.heartbeatAsBench({
      sessionId: AgentQuestionFixtures.SESSION,
      agentId: props.agentId,
      status: 'question',
      question: { text: 'Allow rm -rf?' },
    });
    return this.dismissOpened();
  }
}
