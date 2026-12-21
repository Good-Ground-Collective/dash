import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ArtifactScratch } from '#src/__tests__/support/artifact-scratch/artifact-scratch.js';
import { VerdictFiles } from '#src/__tests__/support/verdict-files/verdict-files.js';
import { MailboxTaskArtifactPublisher } from '#src/services/task-artifact-publisher/task-artifact-publisher.js';

let scratch: ArtifactScratch;

beforeEach(() => {
  scratch = new ArtifactScratch();
});

afterEach(async () => {
  await scratch.remove();
});

class Publishing {
  static request(markdown = '# Answer\n\nIt works.') {
    return {
      mailboxRoot: scratch.directory,
      sessionId: ArtifactScratch.SESSION,
      title: 'The answer',
      markdown,
      links: { repository: 'acme/widgets', ticket: '#7' },
      audience: 'owner' as const,
    };
  }

  static publish(subject: MailboxTaskArtifactPublisher, markdown?: string) {
    return subject.publishDocument(Publishing.request(markdown));
  }

  /** The ID of the artifact the session has put in its outbox, once it is there. */
  static async publishedArtifact(): Promise<string> {
    const envelopeId = await scratch.untilPublished(ArtifactScratch.SESSION);

    return (await scratch.envelope(envelopeId)).payload.artifactId;
  }

  /** The temporary files the publisher left in the session's `artifacts/` folder. */
  static async leftovers(): Promise<string[]> {
    const artifacts = path.join(
      scratch.mailbox().sessionDirectory,
      'artifacts',
    );

    return (await readdir(artifacts)).filter((name) =>
      name.startsWith('.task-'),
    );
  }
}

describe('MailboxTaskArtifactPublisher', () => {
  it('writes a document envelope with the given links and audience, and reports queued without a verdict', async () => {
    const result = await Publishing.publish(
      new MailboxTaskArtifactPublisher({ waitLimitMs: 0 }),
    );
    const outbox = await readdir(scratch.mailbox().outboxDirectory);
    const envelope = await scratch.envelope(outbox[0]!.replace(/\.json$/, ''));

    expect(result).toMatchObject({ version: 1, verdict: 'queued' });
    expect(envelope.payload).toMatchObject({
      artifactId: result.artifactId,
      kind: 'document',
      title: 'The answer',
      audience: 'owner',
      links: { repository: 'acme/widgets', ticket: '#7' },
    });
    expect(envelope.payload.variants).toHaveLength(1);
    expect(envelope.payload.variants[0]!.content.mediaType).toBe(
      'text/markdown',
    );
  });

  it('removes the temporary markdown file once published', async () => {
    await Publishing.publish(
      new MailboxTaskArtifactPublisher({ waitLimitMs: 0 }),
    );

    expect(await Publishing.leftovers()).toEqual([]);
  });
});

describe('MailboxTaskArtifactPublisher when publishing fails or is stopped', () => {
  it('removes the temporary markdown file and rejects when publishing fails', async () => {
    const subject = new MailboxTaskArtifactPublisher({ waitLimitMs: 0 });

    await expect(
      Publishing.publish(subject, 'x'.repeat(3 * 1024 * 1024)),
    ).rejects.toThrow();

    expect(await Publishing.leftovers()).toEqual([]);
  });

  it('reports queued when the signal is already aborted', async () => {
    const subject = new MailboxTaskArtifactPublisher({ waitLimitMs: 5_000 });

    const result = await subject.publishDocument({
      ...Publishing.request(),
      signal: AbortSignal.abort(),
    });

    expect(result.verdict).toBe('queued');
  });
});

describe('MailboxTaskArtifactPublisher verdict files', () => {
  it.each([
    ['accepted', 'accepted'],
    ['rejected', 'rejected'],
  ] as const)('reports a %s verdict file as %s', async (state, verdict) => {
    const subject = new MailboxTaskArtifactPublisher({
      waitLimitMs: 10_000,
      pollIntervalMs: 20,
    });
    const pending = Publishing.publish(subject);
    const artifactId = await Publishing.publishedArtifact();

    await VerdictFiles.writeStatus({
      mailbox: scratch.mailbox(),
      artifactId,
      content: VerdictFiles.status({ artifactId, state }),
    });

    expect((await pending).verdict).toBe(verdict);
  });

  it('reports a refusal record as rejected', async () => {
    const subject = new MailboxTaskArtifactPublisher({
      waitLimitMs: 10_000,
      pollIntervalMs: 20,
    });
    const pending = Publishing.publish(subject);
    const artifactId = await Publishing.publishedArtifact();

    await VerdictFiles.writeRefusal({
      mailbox: scratch.mailbox(),
      artifactId,
      content: VerdictFiles.refusal({ artifactId }),
    });

    expect((await pending).verdict).toBe('rejected');
  });
});
