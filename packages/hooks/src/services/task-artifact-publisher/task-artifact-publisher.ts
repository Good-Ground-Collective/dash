import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import {
  MailboxArtifactPublisher,
  type ArtifactPublisher,
} from '#src/services/artifact-publisher/artifact-publisher.js';
import type { ArtifactRequest } from '#src/services/artifact-publisher/artifact-request.js';
import {
  type VerdictWaiter,
  MailboxVerdictWaiter,
} from '#src/services/verdict-waiter/verdict-waiter.js';

const taskArtifactPublisherPropsSchema = z.object({
  publisher: z
    .custom<ArtifactPublisher>()
    .default(() => new MailboxArtifactPublisher())
    .describe('Writes the `agent.artifact` envelope and its content.'),
  waiter: z
    .custom<VerdictWaiter>()
    .default(() => new MailboxVerdictWaiter())
    .describe("Waits for Dash's verdict on the published version."),
  waitLimitMs: z
    .int()
    .nonnegative()
    .default(MailboxVerdictWaiter.LIMIT_MS)
    .describe('How long to wait for the verdict before reporting `queued`.'),
});

export type TaskArtifactPublisherProps = z.input<
  typeof taskArtifactPublisherPropsSchema
>;

const documentRequestSchema = z.object({
  mailboxRoot: z
    .string()
    .startsWith('/')
    .describe("The folder holding every session's mailbox."),
  sessionId: z.string().min(1).describe('The task session that publishes.'),
  title: z.string().min(1).max(200).describe('The title of the document.'),
  markdown: z
    .string()
    .min(1)
    .describe('The document. At most 2 MiB once encoded.'),
  links: z
    .custom<ArtifactRequest['links']>()
    .describe(
      'Where the document comes from, given explicitly: a task session runs no mission to infer them from.',
    ),
  audience: z.enum(['owner', 'record']).describe('Who the document is for.'),
  signal: z
    .instanceof(AbortSignal)
    .optional()
    .describe('Aborting it ends the wait for the verdict.'),
});

export type TaskDocumentRequest = z.input<typeof documentRequestSchema>;

/** What Dash decided about the published document: `queued` when it has not decided yet. */
export interface TaskDocumentResult {
  artifactId: string;
  version: number;
  verdict: 'accepted' | 'rejected' | 'queued';
}

/** Publishes the answer of a task session to Dash as a document. */
export interface TaskDocumentPublisher {
  publishDocument(request: TaskDocumentRequest): Promise<TaskDocumentResult>;
}

/**
 * A `TaskDocumentPublisher` on the session mailbox. The markdown goes to a dot-named file in the
 * session's `artifacts/` folder, which is its one variant, and is removed once published. The
 * wait for the verdict is the one `publish_artifact` makes: a refusal record counts as
 * `rejected`, and no verdict within the limit, or an aborted wait, is `queued`.
 */
export class TaskArtifactPublisher implements TaskDocumentPublisher {
  private readonly publisher: ArtifactPublisher;
  private readonly waiter: VerdictWaiter;
  private readonly waitLimitMs: number;

  constructor(props: TaskArtifactPublisherProps = {}) {
    const valid = taskArtifactPublisherPropsSchema.parse(props);

    this.publisher = valid.publisher;
    this.waiter = valid.waiter;
    this.waitLimitMs = valid.waitLimitMs;
  }

  async publishDocument(
    request: TaskDocumentRequest,
  ): Promise<TaskDocumentResult> {
    const valid = documentRequestSchema.parse(request);
    const mailbox = new SessionMailbox({
      root: valid.mailboxRoot,
      sessionId: valid.sessionId,
    });
    const folder = path.join(mailbox.sessionDirectory, 'artifacts');
    const file = path.join(folder, `.task-${randomUUID()}.md`);

    await mkdir(folder, { recursive: true, mode: 0o700 });
    await writeFile(file, valid.markdown, { mode: 0o600 });

    try {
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
        verdict: TaskArtifactPublisher.verdict(outcome.status),
      };
    } finally {
      await rm(file, { force: true });
    }
  }

  private static verdict(status: string): TaskDocumentResult['verdict'] {
    if (status === 'accepted') {
      return 'accepted';
    }

    return status === 'rejected' || status === 'refused'
      ? 'rejected'
      : 'queued';
  }
}
