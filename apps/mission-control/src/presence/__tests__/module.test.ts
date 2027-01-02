import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { EntityTag } from '#src/benches/services/entity-tag/entity-tag.ts';
import {
  PresenceHarness,
  reviewerKey,
  studioMacKey,
} from '#src/presence/__tests__/support/presence-harness.ts';

const away = { away: true, updatedAt: null };

let served: PresenceHarness;

beforeEach(() => {
  served = new PresenceHarness();
});

afterEach(async () => {
  await served.stop();
});

describe('key presence reads', () => {
  it.each([
    ['a bench', 'studio-mac', studioMacKey],
    ['an agent', 'ci-reviewer', reviewerKey],
  ])('answer %s that the person is away, with an ETag', async (...row) => {
    const [, reporterName, key] = row;
    const response = await served.keyReads({
      reporterName,
      secret: key.keyId,
      ifNoneMatch: null,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(away);
    expect(response.headers['etag']).toBe(EntityTag.of(away));
    expect(response.headers['cache-control']).toBe('private, no-cache');
  });

  it('answer 304 with no body to the ETag of that answer', async () => {
    const response = await served.keyReads({
      reporterName: 'studio-mac',
      secret: studioMacKey.keyId,
      ifNoneMatch: EntityTag.of(away),
    });

    expect(response.statusCode).toBe(304);
    expect(response.body).toBe('');
  });

  it.each([
    ['never switched it', { away: false, updatedAt: null }],
    ['switched it off', { away: false, updatedAt: '2026-12-04T10:00:00.000Z' }],
  ])(
    'give the answer to a caller holding the tag of one who %s',
    async (_name, older) => {
      const response = await served.keyReads({
        reporterName: 'studio-mac',
        secret: studioMacKey.keyId,
        ifNoneMatch: EntityTag.of(older),
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(away);
    },
  );
});

describe('key presence writes', () => {
  it.each([true, false])(
    'answer that the person is away to one asking for %s, and keep doing so',
    async (asked) => {
      const write = await served.keyWrites({
        reporterName: 'studio-mac',
        secret: studioMacKey.keyId,
        body: { away: asked },
      });
      const read = await served.keyReads({
        reporterName: 'studio-mac',
        secret: studioMacKey.keyId,
        ifNoneMatch: null,
      });

      expect(write.statusCode).toBe(200);
      expect(write.json()).toEqual(away);
      expect(read.json()).toEqual(away);
    },
  );

  it('refuse a body that says neither', async () => {
    const response = await served.keyWrites({
      reporterName: 'studio-mac',
      secret: studioMacKey.keyId,
      body: {},
    });

    expect(response.statusCode).toBe(400);
  });
});

describe('key presence access', () => {
  it('refuse an agent key that reads as another agent', async () => {
    const response = await served.keyReads({
      reporterName: 'someone-else',
      secret: reviewerKey.keyId,
      ifNoneMatch: null,
    });

    expect(response.statusCode).toBe(403);
  });

  it('refuse an agent key that writes as another agent', async () => {
    const response = await served.keyWrites({
      reporterName: 'someone-else',
      secret: reviewerKey.keyId,
      body: { away: false },
    });

    expect(response.statusCode).toBe(403);
  });

  it('refuse a request without a known key', async () => {
    const response = await served.keyReads({
      reporterName: 'studio-mac',
      secret: 'unknown',
      ifNoneMatch: null,
    });

    expect(response.statusCode).toBe(401);
  });
});
