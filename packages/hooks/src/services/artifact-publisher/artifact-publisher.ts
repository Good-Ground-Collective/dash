import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import { agentArtifact } from '@good-ground-collective/agentic-communication-standards';
import type { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { OrderedEnvelopeId } from '#src/services/ordered-envelope-id/ordered-envelope-id.js';
import {
  ArtifactRecordError,
  InvalidArtifactEnvelopeError,
  UnknownArtifactError,
} from '#src/services/artifact-publisher/artifact-errors.js';
import {
  type ArtifactContent,
  ArtifactContentCheck,
} from '#src/services/artifact-publisher/artifact-content-check.js';
import { FileArtifactFolder } from '#src/services/artifact-publisher/artifact-folder.js';
import type { ArtifactRequest } from '#src/services/artifact-publisher/artifact-request.js';
import { ArtifactRevision } from '#src/services/artifact-publisher/artifact-revision.js';
import {
  FileLock,
  type ProcessLock,
} from '#src/services/file-lock/file-lock.js';
import {
  FileMailboxWriter,
  type MailboxWriter,
} from '#src/services/mailbox-writer/mailbox-writer.js';

const artifactPublisherPropsSchema = z.object({
  writer: z
    .custom<MailboxWriter>()
    .default(() => new FileMailboxWriter())
    .describe('Where the `agent.artifact` envelope is published.'),
  lockFor: z
    .custom<(lockPath: string) => ProcessLock>()
    .default(
      () => (lockPath: string) =>
        new FileLock({ lockPath, staleMs: 30_000, timeoutMs: 30_000 }),
    )
    .describe(
      'The lock that keeps one artifact`s revisions from sharing a version number.',
    ),
});

export type ArtifactPublisherProps = z.input<
  typeof artifactPublisherPropsSchema
>;

interface CheckedVariant {
  key: string;
  label: string;
  description: string | undefined;
  content: ArtifactContent;
}

/** What was published: enough for the agent to refer to the artifact in an `agent.question`. */
export interface PublishedArtifact {
  artifactId: string;
  version: number;
  envelopeId: string;
  variants: { key: string; sha256: string }[];
}

/** Hands an artifact to Dash through a session's mailbox. */
export interface ArtifactPublisher {
  publish(props: {
    mailbox: SessionMailbox;
    sessionId: string;
    request: ArtifactRequest;
    now: Date;
  }): Promise<PublishedArtifact>;
}

/**
 * An `ArtifactPublisher` on the local disk. Every file is checked and the envelope validated
 * before anything is written; then the content files are written, then the envelope, so Dash
 * never sees an envelope whose content is missing; the record of the version comes last, and a
 * failure to save it throws an `ArtifactRecordError` that carries what was published. A
 * revision holds a per-artifact lock from reading the previous version to recording the new one,
 * so overlapping revisions of one artifact get consecutive versions. Once the envelope is
 * written, every later failure reaches the caller as a `PublishedArtifactError`, never as the bare
 * cause (see `ArtifactRevision` for the lock of a revision).
 */
export class MailboxArtifactPublisher implements ArtifactPublisher {
  private readonly writer: MailboxWriter;
  private readonly lockFor: (lockPath: string) => ProcessLock;

  constructor(props: ArtifactPublisherProps = {}) {
    const valid = artifactPublisherPropsSchema.parse(props);

    this.writer = valid.writer;
    this.lockFor = valid.lockFor;
  }

  async publish(props: {
    mailbox: SessionMailbox;
    sessionId: string;
    request: ArtifactRequest;
    now: Date;
  }): Promise<PublishedArtifact> {
    const { mailbox, sessionId, request, now } = props;
    const folder = new FileArtifactFolder({
      directory: path.join(mailbox.sessionDirectory, 'artifacts'),
    });

    const checked = await Promise.all(
      request.variants.map(
        async ({ key, label, description, file, readFrom }) => ({
          key,
          label,
          description,
          content: await ArtifactContentCheck.load({
            file,
            readFrom,
            kind: request.kind,
          }),
        }),
      ),
    );
    const revising = request.artifactId;

    if (revising === undefined) {
      return this.write({ mailbox, sessionId, request, now, checked, folder });
    }

    await mkdir(folder.directory, { recursive: true, mode: 0o700 });
    return ArtifactRevision.hold({
      lock: this.lockFor(
        path.join(folder.directory, `.${z.uuid().parse(revising)}.lock`),
      ),
      write: () =>
        this.write({ mailbox, sessionId, request, now, checked, folder }),
    });
  }

  private async write(props: {
    mailbox: SessionMailbox;
    sessionId: string;
    request: ArtifactRequest;
    now: Date;
    checked: CheckedVariant[];
    folder: FileArtifactFolder;
  }): Promise<PublishedArtifact> {
    const { mailbox, sessionId, request, now, checked, folder } = props;
    const { artifactId, version } = await this.next({
      folder,
      sessionId,
      artifactId: request.artifactId,
    });
    const envelope = MailboxArtifactPublisher.envelope({
      sessionId,
      request,
      checked,
      artifactId,
      version,
      now,
    });

    for (const { content } of checked) {
      await folder.writeContent(content);
    }
    await mkdir(mailbox.outboxDirectory, { recursive: true, mode: 0o700 });
    await this.writer.publish({ mailbox, envelope });

    const published = {
      artifactId,
      version,
      envelopeId: envelope.id,
      variants: checked.map(({ key, content }) => ({
        key,
        sha256: content.sha256,
      })),
    };

    try {
      await folder.recordPublished(artifactId, {
        version,
        envelopeId: envelope.id,
      });
    } catch (cause) {
      throw new ArtifactRecordError({ published, cause });
    }

    return published;
  }

  private async next(props: {
    folder: FileArtifactFolder;
    sessionId: string;
    artifactId: string | undefined;
  }): Promise<{ artifactId: string; version: number }> {
    if (props.artifactId === undefined) {
      return { artifactId: randomUUID(), version: 1 };
    }

    const last = await props.folder.lastPublished(props.artifactId);

    if (last === undefined) {
      throw new UnknownArtifactError({
        artifactId: props.artifactId,
        sessionId: props.sessionId,
      });
    }
    return { artifactId: props.artifactId, version: last.version + 1 };
  }

  private static envelope(props: {
    sessionId: string;
    request: ArtifactRequest;
    checked: CheckedVariant[];
    artifactId: string;
    version: number;
    now: Date;
  }) {
    const { request } = props;
    const hasLinks = Object.values(request.links).some(
      (value) => value !== undefined,
    );
    const parsed = agentArtifact.schema.safeParse({
      schemaVersion: agentArtifact.version,
      kind: agentArtifact.kind,
      id: OrderedEnvelopeId.at(props.now.getTime()),
      emittedAt: props.now.toISOString(),
      payload: {
        sessionId: props.sessionId,
        agentId: request.agentId,
        artifactId: props.artifactId,
        version: props.version,
        title: request.title,
        kind: request.kind,
        widths: request.widths,
        links: hasLinks ? request.links : undefined,
        audience: request.audience,
        variants: props.checked.map(({ key, label, description, content }) => ({
          key,
          label,
          description,
          content: {
            sha256: content.sha256,
            bytes: content.bytes.length,
            mediaType: content.mediaType,
          },
        })),
        addresses: request.addresses,
      },
    });

    if (!parsed.success) {
      throw new InvalidArtifactEnvelopeError({
        issues: parsed.error.issues.map(
          ({ path: at, message }) => `${at.join('.')}: ${message}`,
        ),
      });
    }
    return parsed.data;
  }
}
