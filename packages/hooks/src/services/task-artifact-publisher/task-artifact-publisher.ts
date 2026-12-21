import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { MailboxArtifactPublisher } from '#src/services/artifact-publisher/artifact-publisher.js';
import {
  taskDocumentRequestSchema,
  type TaskDocumentRequest,
  type TaskDocumentResult,
} from '#src/services/task-artifact-publisher/task-document-request.js';
import type { VerdictOutcome } from '#src/services/verdict-waiter/verdict-outcome.js';
import { MailboxVerdictWaiter } from '#src/services/verdict-waiter/verdict-waiter.js';

const taskArtifactPublisherPropsSchema = z.object({
  pollIntervalMs: z
    .int()
    .positive()
    .default(1_000)
    .describe(
      'How often the wait looks for the verdict when the file-system watch reports nothing.',
    ),
  waitLimitMs: z
    .int()
    .nonnegative()
    .default(MailboxVerdictWaiter.LIMIT_MS)
    .describe('How long to wait for the verdict before reporting `queued`.'),
});

export type TaskArtifactPublisherProps = z.input<
  typeof taskArtifactPublisherPropsSchema
>;

/** Publishes the answer of a task session to Dash as a document. */
export interface TaskArtifactPublisher {
  publishDocument(request: TaskDocumentRequest): Promise<TaskDocumentResult>;
}

/**
 * A `TaskArtifactPublisher` on the session mailbox. The markdown goes to a dot-named file in the
 * session's `artifacts/` folder, which is its one variant, and is removed whether or not it was
 * published. The wait for the verdict is the one `publish_artifact` makes: a refusal record
 * counts as `rejected`, and no verdict within the limit, or an aborted wait, is `queued`.
 */
export class MailboxTaskArtifactPublisher implements TaskArtifactPublisher {
  private readonly publisher = new MailboxArtifactPublisher();
  private readonly waiter: MailboxVerdictWaiter;
  private readonly waitLimitMs: number;

  constructor(props: TaskArtifactPublisherProps = {}) {
    const valid = taskArtifactPublisherPropsSchema.parse(props);

    this.waiter = new MailboxVerdictWaiter({
      pollIntervalMs: valid.pollIntervalMs,
    });
    this.waitLimitMs = valid.waitLimitMs;
  }

  async publishDocument(
    request: TaskDocumentRequest,
  ): Promise<TaskDocumentResult> {
    const valid = taskDocumentRequestSchema.parse(request);
    const mailbox = new SessionMailbox({
      root: valid.mailboxRoot,
      sessionId: valid.sessionId,
    });
    const folder = path.join(mailbox.sessionDirectory, 'artifacts');
    const file = path.join(folder, `.task-${randomUUID()}.md`);

    await mkdir(folder, { recursive: true, mode: 0o700 });

    try {
      await writeFile(file, valid.markdown, { mode: 0o600 });

      const published = await this.publisher.publish({
        mailbox,
        sessionId: valid.sessionId,
        now: new Date(),
        request: {
          kind: 'document',
          widths: ['compact', 'wide'],
          title: valid.title,
          variants: [{ key: 'document', label: valid.title, file }],
          audience: valid.audience,
          links: valid.links,
        },
      });
      const outcome = await this.waiter.wait({
        mailbox,
        sessionId: valid.sessionId,
        artifactId: published.artifactId,
        version: published.version,
        timeoutMs: this.waitLimitMs,
        signal: valid.signal,
      });

      return {
        artifactId: published.artifactId,
        version: published.version,
        verdict: MailboxTaskArtifactPublisher.verdict(outcome.status),
      };
    } finally {
      await rm(file, { force: true });
    }
  }

  private static verdict(
    status: VerdictOutcome['status'],
  ): TaskDocumentResult['verdict'] {
    switch (status) {
      case 'accepted':
        return 'accepted';
      case 'rejected':
      case 'refused':
        return 'rejected';
      case 'timed-out':
      case 'cancelled':
        return 'queued';
    }
  }
}
