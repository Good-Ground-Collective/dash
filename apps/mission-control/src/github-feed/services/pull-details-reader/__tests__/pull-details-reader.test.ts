import { describe, expect, it } from 'vitest';

import { FakeGuestPullDetails } from '#src/github-feed/__tests__/support/pull-details/fake-guest-pull-details.ts';
import { FakePullDetails } from '#src/github-feed/__tests__/support/pull-details/fake-pull-details.ts';
import type { PullRequestTarget } from '#src/github-feed/contracts/pull-request-target.ts';
import { PullRequestUnknownError } from '#src/github-feed/errors.ts';
import type { PullDetailsRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import { CachedPullDetailsReader } from '#src/github-feed/services/pull-details-reader/pull-details-reader.ts';

class FixedTarget implements PullDetailsRepository {
  private readonly target: PullRequestTarget;

  constructor(target: PullRequestTarget) {
    this.target = target;
  }

  async pullRequestFor(): Promise<PullRequestTarget | null> {
    await Promise.resolve();
    return this.target;
  }
}

class Reading {
  static ownedTarget(): PullRequestTarget {
    return {
      connectionId: 'owned-connection',
      kind: 'owned',
      installationId: '42',
      repository: 'acme/app',
      number: 1,
    };
  }

  static guestTarget(): PullRequestTarget {
    return {
      connectionId: 'guest-connection',
      kind: 'guest',
      installationId: null,
      repository: 'acme/app',
      number: 1,
    };
  }
}

describe('CachedPullDetailsReader without a reader for the connection', () => {
  it('does not read an owned pull request when the GitHub App is not configured', async () => {
    const guest = new FakeGuestPullDetails();
    const reader = new CachedPullDetailsReader({
      targets: new FixedTarget(Reading.ownedTarget()),
      owned: null,
      guest,
      guestTokens: { open: () => Promise.resolve(null) },
    });

    await expect(reader.read({ userId: 'ada', id: 'PR_1' })).rejects.toThrow(
      PullRequestUnknownError,
    );
    expect(guest.queries).toEqual([]);
  });

  it('does not read a guest pull request when GitHub offers no guest read', async () => {
    const owned = new FakePullDetails();
    const reader = new CachedPullDetailsReader({
      targets: new FixedTarget(Reading.guestTarget()),
      owned,
      guest: null,
      guestTokens: { open: () => Promise.resolve(null) },
    });

    await expect(reader.read({ userId: 'ada', id: 'PR_1' })).rejects.toThrow(
      PullRequestUnknownError,
    );
    expect(owned.queries).toEqual([]);
  });

  it('does not read a guest pull request when there is no guest token vault', async () => {
    const owned = new FakePullDetails();
    const guest = new FakeGuestPullDetails();
    const reader = new CachedPullDetailsReader({
      targets: new FixedTarget(Reading.guestTarget()),
      owned,
      guest,
      guestTokens: null,
    });

    await expect(reader.read({ userId: 'ada', id: 'PR_1' })).rejects.toThrow(
      PullRequestUnknownError,
    );
    expect(owned.queries).toEqual([]);
    expect(guest.queries).toEqual([]);
  });
});
