import { describe, expect, it } from 'vitest';

import { GithubRateLimitSignal } from '#src/services/github-graphql/github-rate-limit-signal.ts';

const now = new Date('2026-11-29T12:00:00Z');
const resetHeaders = {
  'x-ratelimit-reset': String(Date.parse('2026-11-29T13:00:00Z') / 1000),
};

describe('GithubRateLimitSignal envelopes', () => {
  it.each([
    {
      says: 'type RATE_LIMITED',
      error: { type: 'RATE_LIMITED', message: 'x' },
    },
    {
      says: 'API rate limit exceeded',
      error: { message: 'API rate limit exceeded for installation ID 1' },
    },
    {
      says: 'API rate limit already exceeded',
      error: {
        message: 'API rate limit already exceeded for installation ID 1.',
      },
    },
  ])('reads the reset time when an error $says', ({ error }) => {
    expect(
      GithubRateLimitSignal.fromEnvelope({
        errors: [{ message: 'Other', type: 'NOT_FOUND' }, error],
        headers: resetHeaders,
        now,
      }),
    ).toEqual(new Date('2026-11-29T13:00:00Z'));
  });

  it('is silent about errors that are not about the budget', () => {
    expect(
      GithubRateLimitSignal.fromEnvelope({
        errors: [{ type: 'NOT_FOUND', message: 'Could not resolve' }],
        headers: resetHeaders,
        now,
      }),
    ).toBeNull();
  });

  it('tries again in a quarter of an hour when GitHub names no reset time', () => {
    expect(
      GithubRateLimitSignal.fromEnvelope({
        errors: [{ type: 'RATE_LIMITED', message: 'x' }],
        headers: {},
        now,
      }),
    ).toEqual(new Date('2026-11-29T12:15:00Z'));
  });
});

describe('GithubRateLimitSignal HTTP refusals', () => {
  it.each([
    {
      says: 'a 429 with retry-after',
      thrown: { status: 429, response: { headers: { 'retry-after': 90 } } },
      resetAt: new Date('2026-11-29T12:01:30Z'),
    },
    {
      says: 'a 403 with no requests remaining',
      thrown: {
        status: 403,
        response: {
          headers: { 'x-ratelimit-remaining': '0', ...resetHeaders },
        },
      },
      resetAt: new Date('2026-11-29T13:00:00Z'),
    },
    {
      says: 'a 403 with retry-after',
      thrown: { status: 403, response: { headers: { 'retry-after': '60' } } },
      resetAt: new Date('2026-11-29T12:01:00Z'),
    },
    {
      says: 'a 403 whose message says rate limit, with no headers',
      thrown: {
        status: 403,
        message: 'You have exceeded a secondary rate limit',
        response: { headers: {} },
      },
      resetAt: new Date('2026-11-29T12:15:00Z'),
    },
  ])('reads the reset time from $says', ({ thrown, resetAt }) => {
    expect(GithubRateLimitSignal.fromHttpError({ thrown, now })).toEqual(
      resetAt,
    );
  });

  it.each([
    { says: 'a plain 403', thrown: { status: 403, response: { headers: {} } } },
    {
      says: 'a 403 with requests remaining',
      thrown: {
        status: 403,
        response: { headers: { 'x-ratelimit-remaining': '12' } },
      },
    },
    { says: 'a 401', thrown: { status: 401 } },
    { says: 'a failure that never reached GitHub', thrown: new Error('down') },
  ])('does not take $says for a spent budget', ({ thrown }) => {
    expect(GithubRateLimitSignal.fromHttpError({ thrown, now })).toBeNull();
  });
});
