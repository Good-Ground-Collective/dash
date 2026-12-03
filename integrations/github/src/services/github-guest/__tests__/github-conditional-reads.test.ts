import {
  GuestTokenRejectedError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { FakeGuestGithub } from '#src/__tests__/support/fake-guest-github.ts';
import { EtagGithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';

const userSchema = z.object({ login: z.string() });
const connectionId = '5b0e4d1c-0000-4000-8000-000000000001';

class Reading {
  readonly github = new FakeGuestGithub();
  readonly reads = new EtagGithubConditionalReads({
    transport: this.github.transport,
  });

  get(props: { scope?: string; token?: string; accept?: string } = {}) {
    return this.reads.get({
      scope: props.scope ?? connectionId,
      route: 'GET /user',
      token: props.token ?? 'github_pat_fake',
      schema: userSchema,
      accept: props.accept,
    });
  }
}

describe('EtagGithubConditionalReads', () => {
  it('asks again with the ETag it was given and answers 304 from what it remembered', async () => {
    const reading = new Reading();
    reading.github.on({
      method: 'GET',
      path: '/user',
      reply: { body: { login: 'ada-example' }, headers: { etag: '"v1"' } },
    });

    const first = await reading.get();
    const second = await reading.get();

    expect(first.data).toEqual({ login: 'ada-example' });
    expect(second.data).toEqual({ login: 'ada-example' });
    expect(reading.github.calls.map(({ ifNoneMatch }) => ifNoneMatch)).toEqual([
      null,
      '"v1"',
    ]);
  });

  it('answers 304 with the headers of the answer it replays, such as link', async () => {
    const reading = new Reading();
    reading.github.on({
      method: 'GET',
      path: '/user',
      reply: {
        body: { login: 'ada-example' },
        headers: {
          etag: '"v1"',
          link: '<https://api.github.com/user?page=3>; rel="last"',
        },
      },
    });

    await reading.get();
    const replayed = await reading.get();

    expect(replayed.headers['link']).toBe(
      '<https://api.github.com/user?page=3>; rel="last"',
    );
  });

  it('answers the new body when it changed and remembers its ETag instead', async () => {
    const reading = new Reading();
    let version = 1;
    reading.github.on({
      method: 'GET',
      path: '/user',
      reply: () => ({
        body: { login: `ada-${String(version)}` },
        headers: { etag: `"v${String(version)}"` },
      }),
    });

    await reading.get();
    version = 2;
    const changed = await reading.get();
    const again = await reading.get();

    expect(changed.data).toEqual({ login: 'ada-2' });
    expect(again.data).toEqual({ login: 'ada-2' });
    expect(reading.github.calls.map(({ ifNoneMatch }) => ifNoneMatch)).toEqual([
      null,
      '"v1"',
      '"v2"',
    ]);
  });
});

describe('EtagGithubConditionalReads scopes', () => {
  it('never replays one scope’s answer for another', async () => {
    const reading = new Reading();
    reading.github.on({
      method: 'GET',
      path: '/user',
      reply: { body: { login: 'ada-example' }, headers: { etag: '"v1"' } },
    });

    await reading.get();
    await reading.get({ scope: '5b0e4d1c-0000-4000-8000-000000000002' });

    expect(reading.github.calls.map(({ ifNoneMatch }) => ifNoneMatch)).toEqual([
      null,
      null,
    ]);
  });

  it('forgets the oldest answers past its limit', async () => {
    const github = new FakeGuestGithub().on({
      method: 'GET',
      path: '/user',
      reply: { body: { login: 'ada-example' }, headers: { etag: '"v1"' } },
    });
    const reads = new EtagGithubConditionalReads({
      transport: github.transport,
      maxEntries: 1,
    });

    await reads.get({
      scope: 'a',
      route: 'GET /user',
      token: 't',
      schema: userSchema,
    });
    await reads.get({
      scope: 'b',
      route: 'GET /user',
      token: 't',
      schema: userSchema,
    });
    await reads.get({
      scope: 'a',
      route: 'GET /user',
      token: 't',
      schema: userSchema,
    });

    expect(github.calls.map(({ ifNoneMatch }) => ifNoneMatch)).toEqual([
      null,
      null,
      null,
    ]);
  });
});

describe('EtagGithubConditionalReads refusals', () => {
  it('says a token GitHub refuses was rejected', async () => {
    const reading = new Reading();
    reading.github.on({
      method: 'GET',
      path: '/user',
      reply: { status: 401, body: { message: 'Bad credentials' } },
    });

    await expect(reading.get()).rejects.toBeInstanceOf(GuestTokenRejectedError);
  });

  it('says when the token’s budget is back after GitHub reports it spent', async () => {
    const reading = new Reading();
    reading.github.on({
      method: 'GET',
      path: '/user',
      reply: {
        status: 403,
        body: { message: 'API rate limit exceeded' },
        headers: {
          'x-ratelimit-remaining': '0',
          'x-ratelimit-reset': '1798761600',
        },
      },
    });

    await expect(reading.get()).rejects.toMatchObject({
      name: new TrackerRateLimitedError({
        provider: 'github',
        resetAt: new Date(),
      }).name,
      resetAt: new Date(1_798_761_600_000),
    });
  });
});

describe('EtagGithubConditionalReads representations', () => {
  it('asks for the representation it was given and remembers it apart from the default one', async () => {
    const reading = new Reading();
    reading.github.on({
      method: 'GET',
      path: '/user',
      reply: { body: { login: 'ada-example' }, headers: { etag: '"v1"' } },
    });

    await reading.get({ accept: 'application/vnd.github.full+json' });
    await reading.get();
    await reading.get({ accept: 'application/vnd.github.full+json' });

    expect(
      reading.github.calls.map(({ accept, ifNoneMatch }) => [
        accept,
        ifNoneMatch,
      ]),
    ).toEqual([
      ['application/vnd.github.full+json', null],
      ['application/vnd.github.v3+json', null],
      ['application/vnd.github.full+json', '"v1"'],
    ]);
  });
});

describe('EtagGithubConditionalReads getOrRefusal', () => {
  const read = (reading: Reading) =>
    reading.reads.getOrRefusal({
      scope: connectionId,
      route: 'GET /user',
      token: 'github_pat_fake',
      schema: userSchema,
    });

  it('answers what it read', async () => {
    const reading = new Reading();
    reading.github.on({
      method: 'GET',
      path: '/user',
      reply: { body: { login: 'ada-example' } },
    });

    await expect(read(reading)).resolves.toMatchObject({
      outcome: 'read',
      data: { login: 'ada-example' },
    });
  });

  it('tells a refusal (403) from an absence (404)', async () => {
    const refused = new Reading();
    refused.github.on({
      method: 'GET',
      path: '/user',
      reply: { status: 403, body: { message: 'Resource not accessible' } },
    });
    const absent = new Reading();
    absent.github.on({
      method: 'GET',
      path: '/user',
      reply: { status: 404, body: { message: 'Not Found' } },
    });

    await expect(read(refused)).resolves.toEqual({ outcome: 'refused' });
    await expect(read(absent)).resolves.toEqual({ outcome: 'absent' });
  });

  it('still throws a rejected token', async () => {
    const reading = new Reading();
    reading.github.on({
      method: 'GET',
      path: '/user',
      reply: { status: 401, body: { message: 'Bad credentials' } },
    });

    await expect(read(reading)).rejects.toBeInstanceOf(GuestTokenRejectedError);
  });
});
