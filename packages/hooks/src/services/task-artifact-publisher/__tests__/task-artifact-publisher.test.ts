import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ArtifactScratch } from '#src/__tests__/support/artifact-scratch/artifact-scratch.js';
import { VerdictFiles } from '#src/__tests__/support/verdict-files/verdict-files.js';
import { TaskArtifactPublisher } from '#src/services/task-artifact-publisher/task-artifact-publisher.js';

let scratch: ArtifactScratch;

beforeEach(() => {
  scratch = new ArtifactScratch();
});

afterEach(async () => {
  await scratch.remove();
});

class Publishing {
  static publish(
    subject: TaskArtifactPublisher,
    markdown = '# Answer\n\nIt works.',
  ) {
    return subject.publishDocument({
      mailboxRoot: scratch.directory,
      sessionId: ArtifactScratch.SESSION,
      title: 'The answer',
      markdown,
      links: { repository: 'acme/widgets', ticket: '#7' },
      audience: 'owner',
    });
  }
}

describe('TaskArtifactPublisher', () => {
  it('writes a document envelope with the given links and audience, and reports queued without a verdict', async () => {
    const result = await Publishing.publish(
      new TaskArtifactPublisher({ waitLimitMs: 0 }),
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
    await Publishing.publish(new TaskArtifactPublisher({ waitLimitMs: 0 }));
    const artifacts = path.join(
      scratch.mailbox().sessionDirectory,
      'artifacts',
    );

    expect(
      (await readdir(artifacts)).filter((name) => name.startsWith('.task-')),
    ).toEqual([]);
  });

  it.each([
    ['accepted', { status: 'accepted' as const }, 'accepted'],
    ['rejected', { status: 'rejected' as const }, 'rejected'],
    [
      'refused',
      { status: 'refused' as const, reason: 'invalid', issues: [] },
      'rejected',
    ],
    [
      'timed-out',
      { status: 'timed-out' as const, unusableFiles: [] },
      'queued',
    ],
    ['cancelled', { status: 'cancelled' as const }, 'queued'],
  ])('reports a %s wait as %s', async (_label, outcome, verdict) => {
    const subject = new TaskArtifactPublisher({
      waiter: {
        wait: async () => ({
          file: '/unused',
          verdict: VerdictFiles.status().payload,
          ...outcome,
        }),
      },
    });

    expect((await Publishing.publish(subject)).verdict).toBe(verdict);
  });
});
