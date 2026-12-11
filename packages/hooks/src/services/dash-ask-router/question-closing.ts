import { agentAnswer } from '@good-ground-collective/agentic-communication-standards';
import type { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import type { MailboxWriter } from '#src/services/mailbox-writer/mailbox-writer.js';
import { OrderedEnvelopeId } from '#src/services/dash-ask-router/ordered-envelope-id.js';

const questionClosingPropsSchema = z.object({
  writer: z
    .custom<MailboxWriter>()
    .describe('Where the closing `agent.answer` is published.'),
});

export type QuestionClosingProps = z.input<typeof questionClosingPropsSchema>;

/** The question a closing answer settles. */
export interface ClosedQuestion {
  mailbox: SessionMailbox;
  questionId: string;
  sessionId: string;
}

/** Publishes the `agent.answer` an agent sends when it no longer needs a question answered in Dash. */
export class QuestionClosing {
  private readonly writer: MailboxWriter;

  constructor(props: QuestionClosingProps) {
    this.writer = questionClosingPropsSchema.parse(props).writer;
  }

  /** The agent no longer needs an answer: the question is withdrawn, and the terminal prompt is the way on. */
  async withdraw(
    props: ClosedQuestion & { reason: 'away-off' | 'agent' },
  ): Promise<void> {
    await this.publish(props, {
      outcome: 'withdrawn',
      reason: props.reason,
    });
  }

  /** The question was settled in the terminal and its tool went on to run. Nothing says what the person chose, so no choice is recorded. */
  async answeredInTerminal(props: ClosedQuestion): Promise<void> {
    await this.publish(props, { outcome: 'answered' });
  }

  private async publish(
    question: ClosedQuestion,
    settled: {
      outcome: 'answered' | 'withdrawn';
      reason?: 'away-off' | 'agent';
    },
  ): Promise<void> {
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
        answers: [],
      },
    });

    await this.writer.publish({ mailbox: question.mailbox, envelope });
  }
}
