import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ArtifactScratch } from '#src/__tests__/support/artifact-scratch/artifact-scratch.js';
import {
  ArtifactContentError,
  UnknownArtifactError,
} from '#src/services/artifact-publisher/artifact-errors.js';
import { MailboxArtifactPublisher } from '#src/services/artifact-publisher/artifact-publisher.js';
import {
  FileMailboxWriter,
  type MailboxWriter,
} from '#src/services/mailbox-writer/mailbox-writer.js';

let scratch: ArtifactScratch;

beforeEach(() => {
  scratch = new ArtifactScratch();
});

afterEach(async () => {
  await scratch.remove();
});

describe('MailboxArtifactPublisher publishing a pair', () => {
  it('writes both content files by hash and one valid envelope', async () => {
    const published = await scratch.publish(await scratch.request());
    const envelope = await scratch.envelope(published.envelopeId);
    const artifacts = path.join(
      scratch.mailbox().sessionDirectory,
      'artifacts',
    );

    expect(published.version).toBe(1);
    expect(published.variants.map(({ key }) => key)).toEqual(['A', 'B']);
    expect(envelope.payload).toMatchObject({
      sessionId: ArtifactScratch.SESSION,
      artifactId: published.artifactId,
      version: 1,
      title: 'Pick a layout',
      kind: 'html',
      widths: ['compact', 'wide'],
    });
    expect(
      envelope.payload.variants.map(({ content }) => content.sha256),
    ).toEqual(published.variants.map(({ sha256 }) => sha256));
    expect((await readdir(artifacts)).sort()).toEqual(
      published.variants
        .map(({ sha256 }) => sha256)
        .sort()
        .concat(`.${published.artifactId}.json`)
        .sort(),
    );
    expect(await readdir(scratch.mailbox().outboxDirectory)).toEqual([
      `${published.envelopeId}.json`,
    ]);
  });

  it('writes owner-only files in owner-only folders', async () => {
    const published = await scratch.publish(await scratch.request());
    const artifacts = path.join(
      scratch.mailbox().sessionDirectory,
      'artifacts',
    );
    const content = path.join(artifacts, published.variants[0]?.sha256 ?? '');
    const envelope = scratch.mailbox().outboxFile(published.envelopeId);

    const modes = await Promise.all(
      [artifacts, scratch.mailbox().outboxDirectory, content, envelope].map(
        async (file) => (await stat(file)).mode & 0o777,
      ),
    );

    expect(modes).toEqual([0o700, 0o700, 0o600, 0o600]);
  });
});

describe('MailboxArtifactPublisher links', () => {
  it('puts links in the envelope only when there are some', async () => {
    const without = await scratch.publish(await scratch.request());
    const withLinks = await scratch.publish(
      await scratch.request({
        links: { repository: 'owner/name', branch: 'feat/x', ticket: '#12' },
      }),
    );

    expect((await scratch.envelope(without.envelopeId)).payload.links).toBe(
      undefined,
    );
    expect(
      (await scratch.envelope(withLinks.envelopeId)).payload.links,
    ).toEqual({ repository: 'owner/name', branch: 'feat/x', ticket: '#12' });
  });
});

describe('MailboxArtifactPublisher publishing a revision', () => {
  it('keeps the artifactId, raises the version and fills addresses', async () => {
    const first = await scratch.publish(await scratch.request());

    const second = await scratch.publish(
      await scratch.request({
        artifactId: first.artifactId,
        addresses: [ArtifactScratch.COMMENT_ID],
      }),
    );
    const third = await scratch.publish(
      await scratch.request({ artifactId: first.artifactId }),
    );

    expect(second.artifactId).toBe(first.artifactId);
    expect([second.version, third.version]).toEqual([2, 3]);
    expect(second.envelopeId).not.toBe(first.envelopeId);
    expect(
      (await scratch.envelope(second.envelopeId)).payload.addresses,
    ).toEqual([ArtifactScratch.COMMENT_ID]);
  });

  it('refuses an artifact this session never published', async () => {
    const request = await scratch.request({
      artifactId: ArtifactScratch.COMMENT_ID,
    });

    await expect(scratch.publish(request)).rejects.toBeInstanceOf(
      UnknownArtifactError,
    );
  });
});

describe('MailboxArtifactPublisher overlapping revisions', () => {
  it('gives two overlapping revisions of one artifact consecutive versions', async () => {
    const first = await scratch.publish(await scratch.request());
    const slow: MailboxWriter = {
      async publish(props) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return new FileMailboxWriter().publish(props);
      },
    };
    const publisher = new MailboxArtifactPublisher({ writer: slow });
    const requests = [
      await scratch.request({ artifactId: first.artifactId }),
      await scratch.request({ artifactId: first.artifactId }),
    ];

    const revisions = await Promise.all(
      requests.map((request) => scratch.publish(request, publisher)),
    );

    expect(revisions.map(({ version }) => version).sort()).toEqual([2, 3]);
    expect(new Set(revisions.map(({ envelopeId }) => envelopeId)).size).toBe(2);
  });
});

describe('MailboxArtifactPublisher ordering and failure', () => {
  it('has written every content file before the envelope is published', async () => {
    const seen: string[][] = [];
    const recording: MailboxWriter = {
      async publish(props) {
        seen.push(
          await readdir(
            path.join(scratch.mailbox().sessionDirectory, 'artifacts'),
          ),
        );
        return new FileMailboxWriter().publish(props);
      },
    };

    const published = await scratch.publish(
      await scratch.request(),
      new MailboxArtifactPublisher({ writer: recording }),
    );

    expect(seen).toHaveLength(1);
    expect(seen[0]?.sort()).toEqual(
      published.variants.map(({ sha256 }) => sha256).sort(),
    );
  });

  it('writes nothing when a later file fails its check', async () => {
    const request = await scratch.request();
    request.variants[1] = {
      key: 'B',
      label: 'No viewport',
      file: await scratch.file('bad.html', '<p>'),
    };

    await expect(scratch.publish(request)).rejects.toBeInstanceOf(
      ArtifactContentError,
    );

    await expect(
      stat(scratch.mailbox().sessionDirectory),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('records no version when publishing the envelope fails', async () => {
    const failing: MailboxWriter = {
      publish: () => Promise.reject(new Error('disk full')),
    };

    await expect(
      scratch.publish(
        await scratch.request(),
        new MailboxArtifactPublisher({ writer: failing }),
      ),
    ).rejects.toThrow('disk full');

    const names = await readdir(
      path.join(scratch.mailbox().sessionDirectory, 'artifacts'),
    );
    expect(names.filter((name) => name.endsWith('.json'))).toEqual([]);
  });
});
