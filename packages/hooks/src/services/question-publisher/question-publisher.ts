import { mkdir } from 'node:fs/promises';

import { agentQuestion } from '@good-ground-collective/agentic-communication-standards';
import type { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import {
  FileMailboxWriter,
  type MailboxWriter,
} from '#src/services/mailbox-writer/mailbox-writer.js';
import { OrderedEnvelopeId } from '#src/services/ordered-envelope-id/ordered-envelope-id.js';

const questionPublisherPropsSchema = z.object({
  writer: z
    .custom<MailboxWriter>()
    .default(() => new FileMailboxWriter())
    .describe('Where the `agent.question` envelope is published.'),
});

export type QuestionPublisherProps = z.input<
  typeof questionPublisherPropsSchema
>;

/** The fields of an `agent.question` payload, before the schema fills in its defaults. */
export type QuestionPayload = z.input<typeof agentQuestion.payload>;

/** An `agent.question` envelope that passed its schema. */
export type PublishedQuestion = z.output<typeof agentQuestion.schema>;

/** Puts a question into a session's mailbox for the bench daemon or the relay to carry to Dash. */
export interface QuestionPublisher {
  /** Builds the envelope, stamps it with an ID that sorts by `now`, and publishes it. Throws, writing nothing, when the payload isn't a valid `agent.question`. */
  publish(props: {
    mailbox: SessionMailbox;
    payload: QuestionPayload;
    now: Date;
  }): Promise<PublishedQuestion>;
}

/**
 * A `QuestionPublisher` that writes into the session's outbox on the local disk. The outbox is
 * created owner-only, as the artifact publisher does, because questions can quote private work.
 */
export class MailboxQuestionPublisher implements QuestionPublisher {
  private readonly writer: MailboxWriter;

  constructor(props: QuestionPublisherProps = {}) {
    this.writer = questionPublisherPropsSchema.parse(props).writer;
  }

  async publish(props: {
    mailbox: SessionMailbox;
    payload: QuestionPayload;
    now: Date;
  }): Promise<PublishedQuestion> {
    const question = agentQuestion.schema.parse({
      schemaVersion: agentQuestion.version,
      kind: agentQuestion.kind,
      id: OrderedEnvelopeId.at(props.now.getTime()),
      emittedAt: props.now.toISOString(),
      payload: props.payload,
    });

    await mkdir(props.mailbox.outboxDirectory, {
      recursive: true,
      mode: 0o700,
    });
    await this.writer.publish({ mailbox: props.mailbox, envelope: question });

    return question;
  }
}
