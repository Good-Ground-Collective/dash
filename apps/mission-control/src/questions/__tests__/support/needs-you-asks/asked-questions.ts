import { z } from 'zod';

import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import type {
  MailboxResponse,
  QuestionsHarness,
} from '#src/questions/__tests__/support/questions-harness.ts';

const askedQuestionsPropsSchema = z.object({
  served: z.custom<QuestionsHarness>(),
});

/** A question delivered to the mailbox, with the Needs you item it opened. */
export interface AskedQuestion {
  questionId: string;
  itemId: string;
}

/** Delivers permission asks and plain questions through a harness and answers them from Dash. */
export class AskedQuestions {
  private readonly served: QuestionsHarness;

  constructor(props: z.input<typeof askedQuestionsPropsSchema>) {
    this.served = askedQuestionsPropsSchema.parse(props).served;
  }

  /** Delivers a permission ask under a session of its own. */
  async permission(
    changes: Parameters<typeof AgentQuestionFixtures.permissionMessage>[0] = {},
  ): Promise<AskedQuestion> {
    const ask = AgentQuestionFixtures.permissionMessage(changes);
    await this.served.deliverAsBench([
      { ...ask, payload: { ...ask.payload, sessionId: 'session-permission' } },
    ]);
    return { questionId: ask.id, itemId: await this.served.itemOf(ask.id) };
  }

  /** Delivers a question that is not a permission ask. */
  async plain(): Promise<AskedQuestion> {
    const message = AgentQuestionFixtures.message();
    await this.served.deliverAsBench([message]);
    return {
      questionId: message.id,
      itemId: await this.served.itemOf(message.id),
    };
  }

  /** `POST /api/needs-you/:id/answer` with a decision on the ask. */
  async decide(props: {
    ask: AskedQuestion;
    decision: { behavior: 'allow' | 'deny'; note?: string };
  }): Promise<MailboxResponse> {
    return this.served.answer({
      itemId: props.ask.itemId,
      payload: AgentQuestionFixtures.decisionBody(
        props.ask.questionId,
        props.decision,
      ),
    });
  }

  /** A question heartbeat from the session, which opens a Needs you item of its own. */
  async heartbeatQuestion(props: { text: string }): Promise<void> {
    await this.served.heartbeatAsBench({
      sessionId: AgentQuestionFixtures.SESSION,
      status: 'question',
      question: { text: props.text },
    });
  }
}
