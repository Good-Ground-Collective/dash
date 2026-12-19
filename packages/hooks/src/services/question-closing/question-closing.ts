import {
  type AgentAnswer,
  agentAnswer,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { ClosedQuestion } from '#src/services/question-closing/closed-question.js';
import type { MailboxWriter } from '#src/services/mailbox-writer/mailbox-writer.js';
import { OrderedEnvelopeId } from '#src/services/ordered-envelope-id/ordered-envelope-id.js';

const questionClosingPropsSchema = z.object({
  writer: z
    .custom<MailboxWriter>()
    .describe('Where the closing `agent.answer` is published.'),
});

export type QuestionClosingProps = z.input<typeof questionClosingPropsSchema>;

/** Publishes the `agent.answer` an agent sends when it no longer needs a question answered in Dash. */
export class QuestionClosing {
  private readonly writer: MailboxWriter;

  constructor(props: QuestionClosingProps) {
    this.writer = questionClosingPropsSchema.parse(props).writer;
  }

  /** The agent no longer needs an answer: the question is withdrawn, and the terminal prompt is the way on. Returns the outbox file the withdrawal was published as. */
  async withdraw(
    props: ClosedQuestion & { reason: 'away-off' | 'agent' },
  ): Promise<string> {
    return this.publish(props, {
      outcome: 'withdrawn',
      reason: props.reason,
    });
  }

  /** The question was settled in the terminal and its tool went on to run. Nothing says what the person chose, so no choice is recorded. */
  async answeredInTerminal(props: ClosedQuestion): Promise<void> {
    await this.publish(props, { outcome: 'answered' });
  }

  /** The question was settled in the terminal after Dash gave up on it, and the person's choices were read from the tool's result. */
  async answeredInTerminalWithChoices(
    props: ClosedQuestion & { answers: AgentAnswer['payload']['answers'] },
  ): Promise<void> {
    await this.publish(props, { outcome: 'answered' }, props.answers);
  }

  private async publish(
    question: ClosedQuestion,
    settled: {
      outcome: 'answered' | 'withdrawn';
      reason?: 'away-off' | 'agent';
    },
    answers: AgentAnswer['payload']['answers'] = [],
  ): Promise<string> {
    const envelope = agentAnswer.schema.parse({
      schemaVersion: agentAnswer.version,
      kind: agentAnswer.kind,
      id: OrderedEnvelopeId.after(question.questionId, Date.now()),
      emittedAt: new Date().toISOString(),
      payload: {
        questionId: question.questionId,
        sessionId: question.sessionId,
        ...settled,
        answeredIn: 'terminal',
        answers,
      },
    });

    return this.writer.publish({ mailbox: question.mailbox, envelope });
  }
}
