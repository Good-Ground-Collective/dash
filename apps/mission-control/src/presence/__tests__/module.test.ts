import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  fixedNow,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  graceMacKey,
  PresenceHarness,
  reviewerKey,
  studioMacKey,
  webOrigin,
} from '#src/presence/__tests__/support/presence-harness.ts';

let served: PresenceHarness;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
  served = new PresenceHarness();
});

afterEach(async () => {
  await served.stop();
  vi.useRealTimers();
});

describe('person presence routes', () => {
  it('start not away, with no time', async () => {
    const response = await served.personReads({ userId: adaId });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ away: false, updatedAt: null });
  });

  it('need a signed-in person', async () => {
    const read = await served.personReads({ userId: null });
    const write = await served.personWrites({
      userId: null,
      away: true,
      origin: webOrigin,
      contentType: 'application/json',
    });

    expect(read.statusCode).toBe(401);
    expect(write.statusCode).toBe(401);
  });

  it('switch away on from a web origin and read it back for that person only', async () => {
    const write = await served.personWrites({
      userId: adaId,
      away: true,
      origin: webOrigin,
      contentType: 'application/json',
    });

    expect(write.statusCode).toBe(200);
    expect(write.json()).toEqual({
      away: true,
      updatedAt: fixedNow.toISOString(),
    });
    expect((await served.personReads({ userId: adaId })).json()).toEqual(
      write.json(),
    );
    expect((await served.personReads({ userId: graceId })).json()).toEqual({
      away: false,
      updatedAt: null,
    });
  });
});

describe('person presence writes', () => {
  it.each([
    ['another origin', 'https://evil.example.com', 'application/json', 403],
    ['no origin', null, 'application/json', 403],
    ['a plain text body', webOrigin, 'text/plain', 415],
  ])('refuse a write from %s', async (_name, origin, contentType, status) => {
    const response = await served.personWrites({
      userId: adaId,
      away: true,
      origin,
      contentType,
    });

    expect(response.statusCode).toBe(status);
    expect((await served.personReads({ userId: adaId })).json()).toEqual({
      away: false,
      updatedAt: null,
    });
  });

  it('publish presence.updated to that person on every change', async () => {
    await served.personWrites({
      userId: adaId,
      away: true,
      origin: webOrigin,
      contentType: 'application/json',
    });
    await served.personWrites({
      userId: adaId,
      away: false,
      origin: webOrigin,
      contentType: 'application/json',
    });

    const audience = { kind: 'person', userId: adaId };
    const updatedAt = fixedNow.toISOString();
    expect(served.events).toEqual([
      {
        type: 'presence.updated',
        audience,
        data: { away: true, updatedAt },
      },
      {
        type: 'presence.updated',
        audience,
        data: { away: false, updatedAt },
      },
    ]);
  });
});

describe('key presence routes', () => {
  it('read and write the flag of the person who owns the key', async () => {
    const write = await served.keyWrites({
      reporterName: 'studio-mac',
      secret: studioMacKey.secret,
      away: true,
    });
    const ownAgent = await served.keyReads({
      reporterName: 'ci-reviewer',
      secret: reviewerKey.secret,
      ifNoneMatch: null,
    });
    const otherPerson = await served.keyReads({
      reporterName: 'grace-mac',
      secret: graceMacKey.secret,
      ifNoneMatch: null,
    });

    const expected = { away: true, updatedAt: fixedNow.toISOString() };
    expect(write.json()).toEqual(expected);
    expect(ownAgent.json()).toEqual(expected);
    expect(otherPerson.json()).toEqual({ away: false, updatedAt: null });
    expect((await served.personReads({ userId: adaId })).json()).toEqual(
      expected,
    );
  });

  it('publish presence.updated to the owner when a key switches it', async () => {
    await served.keyWrites({
      reporterName: 'studio-mac',
      secret: studioMacKey.secret,
      away: true,
    });

    expect(served.events).toEqual([
      {
        type: 'presence.updated',
        audience: { kind: 'person', userId: adaId },
        data: { away: true, updatedAt: fixedNow.toISOString() },
      },
    ]);
  });
});

describe('key presence access', () => {
  it('refuse an agent key that names another agent', async () => {
    const response = await served.keyReads({
      reporterName: 'someone-else',
      secret: reviewerKey.secret,
      ifNoneMatch: null,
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

describe('key presence ETag', () => {
  it('answer 304 to an ETag that still matches and 200 once the flag changes', async () => {
    const first = await served.keyReads({
      reporterName: 'studio-mac',
      secret: studioMacKey.secret,
      ifNoneMatch: null,
    });
    const tag = String(first.headers['etag']);

    const unchanged = await served.keyReads({
      reporterName: 'studio-mac',
      secret: studioMacKey.secret,
      ifNoneMatch: tag,
    });
    await served.keyWrites({
      reporterName: 'studio-mac',
      secret: studioMacKey.secret,
      away: true,
    });
    const changed = await served.keyReads({
      reporterName: 'studio-mac',
      secret: studioMacKey.secret,
      ifNoneMatch: tag,
    });

    expect(tag).toMatch(/^"[0-9a-f]{32}"$/u);
    expect(unchanged.statusCode).toBe(304);
    expect(unchanged.body).toBe('');
    expect(changed.statusCode).toBe(200);
    expect(changed.json()).toMatchObject({ away: true });
    expect(changed.headers['etag']).not.toBe(tag);
  });
});
