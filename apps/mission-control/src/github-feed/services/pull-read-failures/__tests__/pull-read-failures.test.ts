import {
  GuestTokenRejectedError,
  GuestTokenUnavailableError,
  PullRequestForbiddenError as ProviderForbiddenError,
  PullRequestNotFoundError as ProviderNotFoundError,
  PullRequestRateLimitedError as ProviderRateLimitedError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import {
  PullRequestForbiddenError,
  PullRequestGuestTokenRejectedError,
  PullRequestRateLimitedError,
  PullRequestUnavailableError,
  PullRequestUnknownError,
} from '#src/github-feed/errors.ts';
import { PullReadFailures } from '#src/github-feed/services/pull-read-failures/pull-read-failures.ts';

const resetAt = new Date('2026-12-01T10:00:00Z');
const missing = new ProviderNotFoundError({
  repository: 'acme-labs/storefront',
  number: 7,
});

const mappings = [
  {
    name: 'a missing pull request',
    failure: missing,
    error: PullRequestUnknownError,
  },
  {
    name: 'a refused permission',
    failure: new ProviderForbiddenError({ repository: 'acme-labs/storefront' }),
    error: PullRequestForbiddenError,
  },
  {
    name: 'a provider rate limit',
    failure: new ProviderRateLimitedError({
      repository: 'acme-labs/storefront',
      resetAt,
    }),
    error: PullRequestRateLimitedError,
  },
  {
    name: 'a tracker rate limit',
    failure: new TrackerRateLimitedError({ provider: 'github', resetAt }),
    error: PullRequestRateLimitedError,
  },
  {
    name: 'a rejected guest token',
    failure: new GuestTokenRejectedError({ provider: 'github' }),
    error: PullRequestGuestTokenRejectedError,
  },
  {
    name: 'an unavailable GitHub',
    failure: new GuestTokenUnavailableError({ provider: 'github' }),
    error: PullRequestUnavailableError,
  },
];

describe('PullReadFailures', () => {
  it.each(mappings)('translates $name to $error.name', (mapping) => {
    expect(() =>
      PullReadFailures.translate({ error: mapping.failure, id: 'PR_one' }),
    ).toThrow(mapping.error);
  });

  it('names the pull request that is unknown', () => {
    expect(() =>
      PullReadFailures.translate({ error: missing, id: 'PR_one' }),
    ).toThrow(new PullRequestUnknownError({ id: 'PR_one' }));
  });

  it('rethrows anything else as it came', () => {
    const other = new Error('disk gone');

    expect(() =>
      PullReadFailures.translate({ error: other, id: 'PR_one' }),
    ).toThrow(other);
  });
});
