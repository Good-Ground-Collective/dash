import type { TaskArtifactPublisher } from '@good-ground-collective/dash-hooks/task-runtime';
import { z } from 'zod';

import type { ArtifactLine } from '#src/protocol/contracts/artifact-line.schema.ts';
import type { StartLine } from '#src/protocol/contracts/start-line.schema.ts';
import type { AnswerPublisher } from '#src/run/services/answer-publisher/answer-publisher.ts';
import type { TextTruncator } from '#src/run/services/text-truncator/text-truncator.ts';
import { Utf8TextTruncator } from '#src/run/services/text-truncator/utf8-text-truncator.ts';

const mailboxAnswerPublisherPropsSchema = z.object({
  publisher: z
    .custom<TaskArtifactPublisher>()
    .describe('Writes the document to the session mailbox.'),
  mailboxRoot: z
    .string()
    .startsWith('/')
    .describe("The folder holding every session's mailbox."),
  titleLimit: z
    .number()
    .int()
    .positive()
    .describe('The most characters of the question the title keeps.'),
  contentLimitBytes: z
    .number()
    .int()
    .positive()
    .describe('The most bytes of the answer the document holds.'),
});

/**
 * An `AnswerPublisher` that publishes the answer as a markdown `document` for the owner. The
 * title is the question on one line and the links are the task's own, given explicitly because a
 * task session runs no mission to infer them from.
 */
export class MailboxAnswerPublisher implements AnswerPublisher {
  private readonly props: z.output<typeof mailboxAnswerPublisherPropsSchema>;
  private readonly truncator: TextTruncator = new Utf8TextTruncator();

  constructor(props: z.input<typeof mailboxAnswerPublisherPropsSchema>) {
    this.props = mailboxAnswerPublisherPropsSchema.parse(props);
  }

  async publish(props: {
    start: StartLine;
    sessionId: string;
    answer: string;
    signal: AbortSignal;
  }): Promise<ArtifactLine> {
    const { start } = props;
    const published = await this.props.publisher.publishDocument({
      mailboxRoot: this.props.mailboxRoot,
      sessionId: props.sessionId,
      title: this.title(start.question),
      markdown: this.truncator.truncate(
        props.answer,
        this.props.contentLimitBytes,
      ),
      audience: 'owner',
      links: {
        initiative: start.links.initiative,
        epic: start.links.epic,
        ticket: start.links.ticket,
        repository: start.repository ?? start.links.repository,
      },
      signal: props.signal,
    });

    return { type: 'artifact', ...published };
  }

  private title(question: string): string {
    const characters = Array.from(question.replace(/\s+/g, ' ').trim());
    const { titleLimit } = this.props;

    if (characters.length === 0) {
      return MailboxAnswerPublisher.FALLBACK_TITLE;
    }
    return characters.length <= titleLimit
      ? characters.join('')
      : `${characters.slice(0, titleLimit - 1).join('')}…`;
  }

  private static readonly FALLBACK_TITLE = 'Research answer';
}
